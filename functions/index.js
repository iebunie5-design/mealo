const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const { GoogleGenerativeAI } = require('@google/generative-ai');

admin.initializeApp();
setGlobalOptions({ region: 'asia-northeast3' }); // 서울 리전

/**
 * 식약처 공공 API로 영양정보 조회
 * https://apis.data.go.kr/1471000/FoodNtrIrdntInfoService1
 * 환경변수: FOOD_API_KEY (공공데이터포털 서비스키)
 */
async function searchFoodNutritionAPI(foodName) {
    const apiKey = process.env.FOOD_API_KEY;
    if (!apiKey) return null;

    try {
        const url = `https://apis.data.go.kr/1471000/FoodNtrIrdntInfoService1/getFoodNtrItdntList1`
            + `?ServiceKey=${encodeURIComponent(apiKey)}`
            + `&food_name=${encodeURIComponent(foodName)}`
            + `&numOfRows=5&pageNo=1&type=json`;

        const res = await fetch(url);
        const text = await res.text();

        let data;
        try {
            data = JSON.parse(text);
        } catch {
            console.error('식약처 API JSON 파싱 실패:', text.substring(0, 300));
            return null;
        }

        // 응답 구조: body.items (배열) 또는 body.items.item (배열)
        let items = data?.body?.items;
        if (items && !Array.isArray(items)) {
            items = items.item;
        }
        if (!items || !Array.isArray(items) || items.length === 0) return null;

        // 이름 길이가 짧은 것이 가장 기본 음식 (예: "김치볶음밥" < "김치볶음밥(닭가슴살)")
        const sorted = [...items].sort((a, b) =>
            (a.DESC_KOR || a.FOOD_NAME || '').length - (b.DESC_KOR || b.FOOD_NAME || '').length
        );
        const item = sorted[0];

        const calories = Math.round(parseFloat(item.NUTR_CONT1) || 0);
        if (calories === 0) return null; // 유효하지 않은 데이터 무시

        return {
            name: item.DESC_KOR || item.FOOD_NAME || foodName,
            calories,
            carbs: Math.round(parseFloat(item.NUTR_CONT2) || 0),
            protein: Math.round(parseFloat(item.NUTR_CONT3) || 0),
            fat: Math.round(parseFloat(item.NUTR_CONT4) || 0),
            servingSize: item.SERVING_WT || item.SERVING_SIZE || '',
            source: 'foodsafety',
        };
    } catch (e) {
        console.error('식약처 API 호출 실패:', e.message);
        return null;
    }
}

// Rate Limiting 헬퍼
async function checkRateLimit(uid) {
    const db = admin.firestore();
    const limitRef = db.doc(`_ratelimit/${uid}`);
    const now = Date.now();
    const windowMs = 60 * 1000;
    const maxPerMin = 10;

    const snap = await limitRef.get();
    let { calls = [], blocked = false } = snap.exists ? snap.data() : {};
    calls = calls.filter(t => now - t < windowMs);

    if (blocked && calls.length >= maxPerMin) {
        throw new HttpsError('resource-exhausted', `분당 ${maxPerMin}회 제한 초과. 잠시 후 시도하세요.`);
    }

    calls.push(now);
    await limitRef.set({ calls, blocked: calls.length >= maxPerMin });
}

/**
 * Gemini Vision으로 음식 인식 + 식약처 API로 영양정보 조회
 * 흐름: 사진 → Gemini(음식명+추정영양) → 식약처API(정확영양) → 응답
 */
exports.analyzeFood = onCall({ enforceAppCheck: false }, async (request) => {
    if (!request.auth) {
        throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
    }

    const { base64, mimeType } = request.data;
    if (!base64 || !mimeType) {
        throw new HttpsError('invalid-argument', '이미지 데이터가 없습니다.');
    }

    await checkRateLimit(request.auth.uid);

    // Gemini Vision API
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!geminiKey) throw new HttpsError('internal', 'Gemini API 키가 설정되지 않았습니다.');

    const genAI = new GoogleGenerativeAI(geminiKey);
    const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

    const prompt = [
        '이 사진에 있는 음식을 확인하세요.',
        '',
        '규칙:',
        '1. 음식이 아닌 것(사람, 동물, 물건 등)이면 confidence를 0으로 하세요.',
        '2. 한국어 음식 이름을 사용하세요 (예: 김치찌개, 비빔밥, 두유).',
        '3. 1인분 기준 예상 칼로리와 영양소(g)를 함께 추정하세요.',
        '4. JSON만 반환 (코드블록 없이):',
        '{"food":"한국어 음식이름","confidence":0.0~1.0,"calories":숫자,"carbs":숫자,"protein":숫자,"fat":숫자}',
    ].join('\n');

    const result = await model.generateContent([
        prompt,
        { inlineData: { data: base64, mimeType } },
    ]);

    const text = result.response.text().trim();
    const m = text.match(/\{[\s\S]*?\}/);
    if (!m) throw new HttpsError('internal', 'AI 응답 파싱 실패');

    const parsed = JSON.parse(m[0]);

    // 인식 실패 (음식 아님)
    if (!parsed.food || parsed.confidence < 0.3) {
        return {
            success: true,
            name: '인식 실패',
            calories: null, carbs: null, protein: null, fat: null,
            confidence: parsed.confidence || 0,
            source: 'none',
        };
    }

    // 식약처 공공 API로 정확한 영양정보 조회
    const nutrition = await searchFoodNutritionAPI(parsed.food);

    if (nutrition) {
        return {
            success: true,
            name: nutrition.name,
            calories: nutrition.calories,
            carbs: nutrition.carbs,
            protein: nutrition.protein,
            fat: nutrition.fat,
            servingSize: nutrition.servingSize,
            confidence: parsed.confidence,
            source: 'foodsafety',
        };
    }

    // 식약처에 없으면 Gemini 추정값 사용
    return {
        success: true,
        name: parsed.food,
        calories: parsed.calories || null,
        carbs: parsed.carbs || null,
        protein: parsed.protein || null,
        fat: parsed.fat || null,
        confidence: parsed.confidence,
        source: 'gemini',
    };
});

/**
 * 수동 음식명 검색 - 식약처 API 우선, Gemini 폴백
 * 사용자가 직접 음식명을 입력하거나 태그를 선택했을 때 호출
 */
exports.searchNutrition = onCall({ enforceAppCheck: false }, async (request) => {
    if (!request.auth) {
        throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
    }

    const { foodName } = request.data;
    if (!foodName || foodName.trim().length === 0) {
        throw new HttpsError('invalid-argument', '음식 이름을 입력하세요.');
    }

    const name = foodName.trim();

    // 1. 식약처 API 먼저
    const nutrition = await searchFoodNutritionAPI(name);
    if (nutrition) {
        return { success: true, ...nutrition };
    }

    // 2. Gemini로 추정
    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
        try {
            const genAI = new GoogleGenerativeAI(geminiKey);
            const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
            const prompt = [
                `"${name}"의 1인분 기준 영양정보를 알려주세요.`,
                'JSON만 반환 (코드블록 없이):',
                '{"food":"음식이름","calories":숫자,"carbs":숫자,"protein":숫자,"fat":숫자}',
            ].join('\n');

            const result = await model.generateContent(prompt);
            const text = result.response.text().trim();
            const match = text.match(/\{[\s\S]*?\}/);
            if (match) {
                const parsed = JSON.parse(match[0]);
                return {
                    success: true,
                    name: parsed.food || name,
                    calories: parsed.calories || 0,
                    carbs: parsed.carbs || 0,
                    protein: parsed.protein || 0,
                    fat: parsed.fat || 0,
                    source: 'gemini',
                };
            }
        } catch (e) {
            console.error('Gemini 영양정보 추정 실패:', e.message);
        }
    }

    return { success: false, name, message: '영양정보를 찾을 수 없습니다.' };
});
