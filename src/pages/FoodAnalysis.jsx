import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import * as tf from '@tensorflow/tfjs';
import * as mobilenet from '@tensorflow-models/mobilenet';
import { db, auth, functions } from '../firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

// 수동 입력용 자주 쓰는 음식 목록 (영양정보는 식약처 API / Gemini에서 조회)
const COMMON_FOODS = [
    '김치찌개', '된장찌개', '순두부찌개', '비빔밥', '볶음밥', '흰밥', '김밥',
    '라면', '짜장면', '냉면', '짬뽕', '떡볶이', '만두',
    '삼겹살', '불고기', '치킨', '제육볶음', '돈까스',
    '피자', '햄버거', '초밥', '카레',
    '미역국', '삼계탕', '떡국', '잡채',
    '계란', '두부', '김치', '떡', '샐러드',
    '사과', '바나나', '귤', '딸기', '포도', '수박',
    '커피', '카페라떼', '두유', '우유', '요거트', '주스',
    '식빵',
];

// MobileNet 영어 라벨 → 한국어 음식명 매핑 (로컬 사전 인식용)
function matchFromMobileNet(predictions) {
    const keywords = {
        '김치찌개': ['kimchi', 'stew', 'red'],
        '된장찌개': ['soybean', 'miso', 'paste'],
        '순두부찌개': ['tofu', 'soft', 'silken'],
        '비빔밥': ['bibimbap', 'rice', 'mixed', 'bowl'],
        '볶음밥': ['fried rice'],
        '흰밥': ['steamed rice'],
        '라면': ['ramen', 'noodle', 'broth', 'instant'],
        '떡볶이': ['rice cake', 'spicy'],
        '삼겹살': ['pork', 'belly', 'barbecue', 'grilled'],
        '불고기': ['beef', 'barbecue', 'marinated'],
        '치킨': ['chicken', 'fried', 'poultry'],
        '피자': ['pizza', 'cheese'],
        '햄버거': ['burger', 'hamburger', 'sandwich'],
        '짜장면': ['noodle', 'black bean', 'sauce'],
        '냉면': ['cold noodle', 'buckwheat'],
        '김밥': ['sushi', 'roll', 'seaweed'],
        '만두': ['dumpling', 'gyoza'],
        '계란': ['egg', 'omelette', 'fried egg'],
        '귤': ['orange', 'citrus', 'mandarin', 'tangerine', 'clementine'],
        '사과': ['apple', 'granny smith'],
        '바나나': ['banana'],
        '딸기': ['strawberry'],
        '포도': ['grape'],
        '수박': ['watermelon'],
        '키위': ['kiwi'],
        '망고': ['mango'],
        '샐러드': ['salad', 'lettuce', 'vegetable'],
        '식빵': ['bread', 'loaf', 'toast'],
        '커피': ['coffee', 'espresso'],
        '카페라떼': ['latte', 'cappuccino'],
        '두유': ['soy milk', 'soymilk', 'soy', 'milk carton'],
        '우유': ['milk', 'dairy'],
        '요거트': ['yogurt', 'yoghurt'],
        '미역국': ['seaweed soup'],
        '삼계탕': ['chicken soup', 'ginseng'],
        '돈까스': ['cutlet', 'pork cutlet', 'tonkatsu', 'schnitzel'],
        '카레': ['curry'],
        '초밥': ['sushi', 'nigiri', 'sashimi'],
        '잡채': ['glass noodle', 'stir fry'],
        '제육볶음': ['spicy pork', 'stir fried pork'],
    };

    let bestName = null, bestScore = 0;
    for (const [foodName, kw] of Object.entries(keywords)) {
        for (const pred of predictions) {
            const label = pred.className.toLowerCase();
            for (const word of kw) {
                if (label.includes(word) && pred.probability > bestScore) {
                    bestScore = pred.probability;
                    bestName = foodName;
                }
            }
        }
    }

    if (!bestName || bestScore < 0.15) {
        return { foodName: null, confidence: bestScore };
    }
    return { foodName: bestName, confidence: bestScore };
}

const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY;

const card = {
    background: 'white', borderRadius: '20px',
    boxShadow: '0 4px 20px rgba(0,0,0,0.08)',
    padding: '20px', width: '100%', boxSizing: 'border-box',
};

// 데이터 출처 표시 텍스트
function sourceLabel(source) {
    if (source === 'foodsafety') return '📊 식약처 공공데이터';
    if (source === 'gemini') return '🤖 AI 추정값';
    return '';
}

export default function FoodAnalysis() {
    const [tfModel, setTfModel] = useState(null);
    const [modelLoading, setModelLoading] = useState(true);
    const [imagePreview, setImagePreview] = useState(null);
    const [imageBase64, setImageBase64] = useState(null);
    const [imageMime, setImageMime] = useState('image/jpeg');
    const [analyzing, setAnalyzing] = useState(false);
    const [analyzeStep, setAnalyzeStep] = useState('');
    const [result, setResult] = useState(null);
    const [customName, setCustomName] = useState('');
    const [searching, setSearching] = useState(false);
    const imgRef = useRef(null);
    const fileRef = useRef(null);
    const cameraRef = useRef(null);
    const videoRef = useRef(null);
    const streamRef = useRef(null);
    const navigate = useNavigate();
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const [showWebcam, setShowWebcam] = useState(false);

    // 카메라 열기 (모바일: 후면 우선 → PC: 웹캠 자동)
    const handleOpenWebcam = async () => {
        try {
            let stream;
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: isMobile ? 'environment' : 'user' },
                    audio: false
                });
            } catch {
                stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            }
            streamRef.current = stream;
            setShowWebcam(true);
            setTimeout(() => {
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    videoRef.current.play();
                }
            }, 100);
        } catch (e) {
            console.error('카메라 접근 실패:', e);
            alert('카메라를 열 수 없습니다.\n· 브라우저 주소창의 카메라 권한을 허용해 주세요.\n· HTTPS 또는 localhost 환경이어야 합니다.');
        }
    };

    const handleCloseWebcam = () => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(t => t.stop());
            streamRef.current = null;
        }
        setShowWebcam(false);
    };

    const handleCaptureWebcam = () => {
        const video = videoRef.current;
        if (!video) return;
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        handleCloseWebcam();
        setImagePreview(dataUrl);
        setImageMime('image/jpeg');
        setImageBase64(dataUrl.split(',')[1]);
    };

    // TF.js 로드
    useEffect(() => {
        (async () => {
            try {
                await tf.ready();
                const m = await mobilenet.load({ version: 2, alpha: 1.0 });
                setTfModel(m);
            } catch (e) {
                console.warn('MobileNet 로딩 실패:', e);
            } finally {
                setModelLoading(false);
            }
        })();
    }, []);

    // imageBase64가 바뀔 때 분석 트리거
    useEffect(() => {
        if (!imageBase64) return;
        runAnalysis(imageBase64);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [imageBase64]);

    const runAnalysis = async (base64) => {
        setAnalyzing(true);
        let identified = false;

        // ① MobileNet 먼저 시도 (로컬, 무료)
        try {
            setAnalyzeStep('🔍 로컬 AI로 분석 중...');
            if (tfModel && imgRef.current) {
                const preds = await tfModel.classify(imgRef.current);
                const r = matchFromMobileNet(preds);
                if (r.foodName && r.confidence >= 0.40) {
                    console.log(`✅ MobileNet: ${r.foodName} (${Math.round(r.confidence * 100)}%)`);
                    // 식약처 API로 영양정보 조회
                    setAnalyzeStep('📊 영양정보 조회 중...');
                    try {
                        const searchNutrition = httpsCallable(functions, 'searchNutrition');
                        const { data } = await searchNutrition({ foodName: r.foodName });
                        if (data.success) {
                            setResult({
                                name: data.name,
                                calories: data.calories,
                                carbs: data.carbs,
                                protein: data.protein,
                                fat: data.fat,
                                servingSize: data.servingSize || '',
                                confidence: r.confidence,
                                source: data.source,
                                usedGemini: false,
                            });
                            identified = true;
                        }
                    } catch (e) {
                        console.error('영양정보 조회 실패:', e);
                    }
                } else {
                    console.log(`⚠️ MobileNet 확신도 낮음 (${Math.round((r.confidence || 0) * 100)}%) → Gemini 시도`);
                }
            }
        } catch (e) { console.error('MobileNet 실패:', e); }

        // ② Gemini Vision (MobileNet 실패 시) - 음식 인식 + 영양정보 조회
        if (!identified) {
            try {
                setAnalyzeStep('🤖 AI가 음식을 분석하고 있어요...');
                const analyzeFood = httpsCallable(functions, 'analyzeFood');
                const { data } = await analyzeFood({ base64, mimeType: imageMime });

                if (data.success) {
                    setResult({
                        name: data.name,
                        calories: data.calories,
                        carbs: data.carbs,
                        protein: data.protein,
                        fat: data.fat,
                        servingSize: data.servingSize || '',
                        confidence: data.confidence,
                        source: data.source,
                        usedGemini: true,
                    });
                }
            } catch (e) {
                console.error('서버 호출 실패:', e?.message || e);
                setResult({
                    name: '인식 실패',
                    calories: null, carbs: null, protein: null, fat: null,
                    confidence: 0, source: 'none', usedGemini: false,
                });
            }
        }

        setAnalyzing(false);
        setAnalyzeStep('');
    };

    const handleImageSelect = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        setImageMime(file.type || 'image/jpeg');
        const reader = new FileReader();
        reader.onload = (ev) => {
            const dataUrl = ev.target.result;
            setImagePreview(dataUrl);
            setResult(null);
            setCustomName('');
            setImageBase64(dataUrl.split(',')[1]);
        };
        reader.readAsDataURL(file);
    };

    const handleReset = () => {
        setImagePreview(null); setImageBase64(null);
        setResult(null); setCustomName('');
        if (fileRef.current) fileRef.current.value = '';
    };

    // 수동 입력 → 식약처 API / Gemini로 영양정보 조회
    const handleApplyCustom = async () => {
        if (!customName.trim()) return;
        setSearching(true);
        try {
            const searchNutrition = httpsCallable(functions, 'searchNutrition');
            const { data } = await searchNutrition({ foodName: customName.trim() });
            if (data.success) {
                setResult({
                    name: data.name,
                    calories: data.calories,
                    carbs: data.carbs,
                    protein: data.protein,
                    fat: data.fat,
                    servingSize: data.servingSize || '',
                    confidence: 1.0,
                    source: data.source,
                    usedGemini: false,
                });
                setCustomName('');
            } else {
                alert('영양정보를 찾을 수 없습니다.');
            }
        } catch (e) {
            console.error('영양정보 검색 실패:', e);
            alert('검색 중 오류가 발생했습니다.');
        }
        setSearching(false);
    };

    const handleSave = async () => {
        try {
            const user = auth.currentUser;
            if (!user) { alert('로그인이 필요합니다.'); return; }
            await addDoc(collection(db, 'mealo_meals'), {
                uid: user.uid,
                name: result.name,
                calories: result.calories,
                carbs: result.carbs,
                protein: result.protein,
                fat: result.fat,
                source: result.source,
                createdAt: serverTimestamp(),
            });
            alert(`✅ "${result.name}" 식단에 저장되었습니다!`);
            navigate('/home');
        } catch (e) {
            console.error('저장 실패:', e);
            alert('저장 중 오류가 발생했습니다.');
        }
    };

    const hasNutrition = result && result.calories != null;

    // ── 모델 로딩 중 ──────────────────────────────
    if (modelLoading) {
        return (
            <>
                <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
                <div style={{ minHeight: '100vh', background: '#F8F9FA', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '20px', maxWidth: '430px', margin: '0 auto' }}>
                    <div style={{ width: '60px', height: '60px', borderRadius: '50%', border: '5px solid #E2E8F0', borderTopColor: '#00C897', animation: 'spin 0.8s linear infinite' }} />
                    <p style={{ color: '#2D3748', fontWeight: '700', fontSize: '16px', margin: 0 }}>AI 모델 로딩 중...</p>
                    <p style={{ color: '#718096', fontSize: '13px', margin: 0 }}>{GEMINI_API_KEY ? '🤖 Gemini Vision 준비 중' : '🔍 MobileNet 준비 중'}</p>
                </div>
            </>
        );
    }

    // ── 웹캠 촬영 화면 ────────────────────────────
    if (showWebcam) {
        return (
            <div style={{ minHeight: '100vh', maxWidth: '430px', margin: '0 auto', background: '#111', display: 'flex', flexDirection: 'column', fontFamily: "'Pretendard',sans-serif", position: 'relative', overflow: 'hidden' }}>
                <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <div style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '20px', background: 'linear-gradient(to bottom,rgba(0,0,0,0.6),transparent)' }}>
                    <button onClick={handleCloseWebcam} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white', borderRadius: '50%', width: '40px', height: '40px', cursor: 'pointer', fontSize: '18px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
                    <span style={{ color: 'white', fontSize: '13px', fontWeight: '700' }}>음식에 맞춰 촬영하세요 📸</span>
                    <div style={{ width: '40px' }} />
                </div>
                <div style={{ position: 'absolute', width: '86vw', height: '86vw', maxWidth: '370px', maxHeight: '370px', top: '50%', left: '50%', transform: 'translate(-50%, -58%)', border: '3px solid rgba(0,200,151,0.95)', borderRadius: '22px', zIndex: 10, pointerEvents: 'none', boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)' }} />
                <div style={{ position: 'absolute', bottom: '160px', left: 0, right: 0, textAlign: 'center', zIndex: 10 }}>
                    <span style={{ color: 'rgba(255,255,255,0.85)', fontSize: '12px', fontWeight: '600', background: 'rgba(0,0,0,0.45)', padding: '5px 14px', borderRadius: '20px' }}>녹색 사각형 안에 음식을 맞춰주세요</span>
                </div>
                <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 10, background: 'rgba(0,0,0,0.7)', padding: '28px 24px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '32px' }}>
                    <button onClick={handleCloseWebcam} style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: 'white', borderRadius: '14px', padding: '12px 22px', cursor: 'pointer', fontSize: '13px', fontWeight: '700' }}>취소</button>
                    <button onClick={handleCaptureWebcam} style={{ width: '76px', height: '76px', borderRadius: '50%', background: 'white', border: '6px solid #00C897', cursor: 'pointer', fontSize: '30px', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 24px rgba(0,200,151,0.7)' }}>📷</button>
                    <div style={{ width: '80px' }} />
                </div>
            </div>
        );
    }

    // ── 사진 업로드 화면 ──────────────────────────
    if (!imagePreview) {
        return (
            <>
                <style>{`@keyframes fadeUp{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}.fa{animation:fadeUp 0.5s ease forwards}`}</style>
                <div className="fa" style={{ minHeight: '100vh', background: '#F8F9FA', display: 'flex', flexDirection: 'column', maxWidth: '430px', margin: '0 auto', fontFamily: "'Pretendard',sans-serif" }}>
                    <div style={{ background: 'linear-gradient(135deg,#00C897 0%,#00A67E 100%)', padding: '24px 20px 52px', borderRadius: '0 0 40px 40px', boxShadow: '0 8px 32px rgba(0,200,151,0.25)' }}>
                        <button
                            onClick={() => navigate('/home')}
                            style={{ background: 'rgba(255,255,255,0.25)', border: 'none', color: 'white', borderRadius: '50%', width: '36px', height: '36px', cursor: 'pointer', fontSize: '16px', marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                        >←</button>
                        <div style={{ textAlign: 'center' }}>
                            {GEMINI_API_KEY && (
                                <div style={{ display: 'inline-block', background: 'rgba(255,255,255,0.2)', borderRadius: '20px', padding: '4px 12px', color: 'white', fontSize: '11px', fontWeight: '700', marginBottom: '10px' }}>
                                    ✨ Gemini Vision AI + 식약처 공공데이터
                                </div>
                            )}
                            <h1 style={{ color: 'white', fontSize: '24px', fontWeight: '800', margin: '0 0 8px' }}>음식 사진을 찍어보세요</h1>
                            <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: '13px', margin: 0 }}>AI 인식 + 식약처 공인 영양정보 ✨</p>
                        </div>
                    </div>

                    <div style={{ padding: '24px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        <div onClick={() => fileRef.current?.click()} style={{ ...card, border: '2px dashed #00C897', background: '#F0FFF9', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '44px 24px', cursor: 'pointer' }}>
                            <span style={{ fontSize: '52px' }}>📸</span>
                            <p style={{ color: '#00C897', fontWeight: '700', fontSize: '15px', margin: '10px 0 4px' }}>사진 선택하기</p>
                            <p style={{ color: '#718096', fontSize: '12px', margin: 0 }}>갤러리 또는 카메라로 찍기</p>
                        </div>
                        <div style={{ display: 'flex', gap: '10px' }}>
                            <button
                                onClick={handleOpenWebcam}
                                style={{ flex: 1, padding: '14px', borderRadius: '14px', background: '#00C897', border: 'none', color: 'white', fontWeight: '700', fontSize: '14px', cursor: 'pointer', boxShadow: '0 4px 16px rgba(0,200,151,0.3)' }}
                            >📷 사진 찍기</button>
                            <button
                                onClick={() => fileRef.current?.click()}
                                style={{ flex: 1, padding: '14px', borderRadius: '14px', background: 'white', border: '2px solid #00C897', color: '#00C897', fontWeight: '700', fontSize: '14px', cursor: 'pointer' }}
                            >🖼️ 갤러리</button>
                        </div>
                        <div style={{ ...card, textAlign: 'center' }}>
                            <p style={{ color: '#718096', fontSize: '12px', margin: '0 0 10px', fontWeight: '600' }}>빠른 검색 태그</p>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center' }}>
                                {COMMON_FOODS.map(name => (
                                    <span key={name} style={{ background: '#F0FFF9', color: '#00C897', padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: '600' }}>{name}</span>
                                ))}
                            </div>
                        </div>
                    </div>
                    <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={handleImageSelect} />
                    <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImageSelect} />
                </div>
            </>
        );
    }

    // ── 분석 중 / 결과 화면 ───────────────────────
    return (
        <>
            <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes fadeUp{from{opacity:0;transform:translateY(20px)}to{opacity:1;transform:translateY(0)}}
        .fa {animation:fadeUp 0.45s ease forwards}
        .fa2{animation:fadeUp 0.45s ease 0.1s both}
        .fa3{animation:fadeUp 0.45s ease 0.2s both}
        .fa4{animation:fadeUp 0.45s ease 0.3s both}
      `}</style>

            {/* 숨겨진 분석용 img (MobileNet용) */}
            <img ref={imgRef} src={imagePreview} alt="분석용" crossOrigin="anonymous" style={{ display: 'none' }} />

            <div style={{ minHeight: '100vh', background: '#F8F9FA', display: 'flex', flexDirection: 'column', maxWidth: '430px', margin: '0 auto', fontFamily: "'Pretendard',sans-serif", paddingBottom: '48px' }}>
                {/* 헤더 */}
                <div style={{ background: 'linear-gradient(135deg,#00C897 0%,#00A67E 100%)', padding: '24px 20px 36px', borderRadius: '0 0 36px 36px', boxShadow: '0 8px 32px rgba(0,200,151,0.25)', display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <button onClick={() => navigate('/home')} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', color: 'white', borderRadius: '50%', width: '36px', height: '36px', cursor: 'pointer', fontSize: '16px', flexShrink: 0 }}>←</button>
                    <div>
                        <h1 style={{ color: 'white', fontSize: '18px', fontWeight: '800', margin: 0 }}>
                            {analyzing ? (analyzeStep || 'AI 분석 중...') : '분석 완료 ✅'}
                        </h1>
                        <p style={{ color: 'rgba(255,255,255,0.75)', fontSize: '12px', margin: '2px 0 0' }}>
                            {result?.source === 'foodsafety' ? '📊 식약처 공인 데이터' :
                             result?.usedGemini ? '🤖 Gemini Vision AI' : '🔍 MobileNet AI'}
                        </p>
                    </div>
                </div>

                <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>

                    {/* 사진 미리보기 */}
                    <div className="fa" style={{ ...card, padding: 0, overflow: 'hidden' }}>
                        <img src={imagePreview} alt="미리보기" style={{ width: '100%', height: '210px', objectFit: 'cover', borderRadius: '20px' }} />
                    </div>

                    {/* 분석 중 스피너 */}
                    {analyzing && (
                        <div style={{ ...card, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', padding: '32px' }}>
                            <div style={{ width: '48px', height: '48px', borderRadius: '50%', border: '5px solid #E2E8F0', borderTopColor: '#00C897', animation: 'spin 0.8s linear infinite' }} />
                            <p style={{ color: '#2D3748', fontWeight: '700', margin: 0, textAlign: 'center', fontSize: '14px' }}>{analyzeStep || 'AI가 분석 중이에요...'}</p>
                        </div>
                    )}

                    {/* 결과 */}
                    {result && !analyzing && (
                        <>
                            {/* 음식명 + 신뢰도 */}
                            <div className="fa2" style={card}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                                    <div style={{ flex: 1 }}>
                                        <p style={{ color: '#718096', fontSize: '12px', margin: '0 0 4px', fontWeight: '600' }}>인식된 음식</p>
                                        <h2 style={{ color: '#2D3748', fontSize: '26px', fontWeight: '800', margin: 0 }}>{result.name}</h2>
                                        <p style={{ color: '#718096', fontSize: '11px', margin: '4px 0 0' }}>
                                            {sourceLabel(result.source)}
                                        </p>
                                    </div>
                                    <div style={{ background: result.confidence >= 0.8 ? '#F0FFF9' : result.confidence >= 0.6 ? '#FFFBF0' : '#FFF5F5', color: result.confidence >= 0.8 ? '#00C897' : result.confidence >= 0.6 ? '#F6AD55' : '#FF6B6B', borderRadius: '14px', padding: '8px 14px', fontSize: '12px', fontWeight: '700', textAlign: 'center', flexShrink: 0 }}>
                                        <div style={{ fontSize: '10px' }}>AI 확신도</div>
                                        <div style={{ fontSize: '20px', lineHeight: 1.2 }}>{Math.round(result.confidence * 100)}%</div>
                                    </div>
                                </div>
                                <div style={{ marginTop: '14px', height: '7px', background: '#E2E8F0', borderRadius: '4px', overflow: 'hidden' }}>
                                    <div style={{ height: '100%', width: `${Math.round(result.confidence * 100)}%`, background: result.confidence >= 0.8 ? '#00C897' : result.confidence >= 0.6 ? '#F6AD55' : '#FF6B6B', borderRadius: '4px', transition: 'width 1s ease' }} />
                                </div>
                            </div>

                            {/* 칼로리 */}
                            {hasNutrition && (
                                <div className="fa2" style={{ ...card, textAlign: 'center', background: 'linear-gradient(135deg,#F0FFF9,#E6FFEE)' }}>
                                    <p style={{ color: '#718096', fontSize: '13px', margin: '0 0 4px', fontWeight: '600' }}>총 칼로리</p>
                                    <p style={{ color: '#00C897', fontSize: '52px', fontWeight: '900', margin: 0, lineHeight: 1 }}>{result.calories}</p>
                                    <p style={{ color: '#718096', fontSize: '15px', margin: '4px 0 0', fontWeight: '600' }}>kcal</p>
                                    {result.servingSize && (
                                        <p style={{ color: '#A0AEC0', fontSize: '11px', margin: '4px 0 0' }}>1회 제공량: {result.servingSize}g</p>
                                    )}
                                </div>
                            )}

                            {/* 영양소 */}
                            {hasNutrition && result.carbs != null && (
                                <div className="fa3" style={{ display: 'flex', gap: '10px' }}>
                                    {[
                                        { label: '탄수화물', value: result.carbs, color: '#667EEA' },
                                        { label: '단백질', value: result.protein, color: '#00C897' },
                                        { label: '지방', value: result.fat, color: '#FF6B6B' },
                                    ].map(n => (
                                        <div key={n.label} style={{ flex: 1, background: 'white', borderRadius: '16px', padding: '16px 8px', textAlign: 'center', boxShadow: '0 4px 16px rgba(0,0,0,0.06)' }}>
                                            <p style={{ color: n.color, fontSize: '22px', fontWeight: '800', margin: 0 }}>{n.value}</p>
                                            <p style={{ color: '#718096', fontSize: '11px', margin: '4px 0 0', fontWeight: '600' }}>{n.label}</p>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* 데이터 출처 배지 */}
                            {hasNutrition && result.source === 'gemini' && (
                                <div className="fa3" style={{ background: '#FFFBF0', border: '1px solid #F6AD55', borderRadius: '12px', padding: '8px 14px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <span style={{ fontSize: '14px' }}>💡</span>
                                    <span style={{ color: '#B7791F', fontSize: '11px', fontWeight: '600' }}>AI 추정값입니다. 실제와 다를 수 있습니다.</span>
                                </div>
                            )}

                            {/* 수정 입력창 */}
                            <div className="fa4" style={{ ...card, border: '2px solid #E2E8F0', background: '#FAFAFA' }}>
                                <p style={{ color: '#2D3748', fontSize: '13px', fontWeight: '700', margin: '0 0 6px' }}>🤔 결과가 다른가요? 직접 수정하세요</p>
                                <p style={{ color: '#718096', fontSize: '11px', margin: '0 0 10px' }}>어떤 음식이든 입력하면 식약처 데이터에서 검색합니다.</p>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <input
                                        value={customName}
                                        onChange={e => setCustomName(e.target.value)}
                                        onKeyDown={e => e.key === 'Enter' && !searching && handleApplyCustom()}
                                        placeholder="예: 두유, 된장찌개, 아보카도..."
                                        disabled={searching}
                                        style={{ flex: 1, padding: '11px 14px', borderRadius: '12px', border: '1.5px solid #E2E8F0', fontSize: '14px', outline: 'none', background: 'white', color: '#2D3748' }}
                                    />
                                    <button onClick={handleApplyCustom} disabled={searching} style={{ padding: '11px 16px', borderRadius: '12px', background: searching ? '#CBD5E0' : '#00C897', border: 'none', color: 'white', fontWeight: '700', fontSize: '13px', cursor: searching ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}>
                                        {searching ? '검색중...' : '검색'}
                                    </button>
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
                                    {COMMON_FOODS.map(name => (
                                        <span key={name} onClick={() => !searching && setCustomName(name)} style={{ background: customName === name ? '#00C897' : '#F0FFF9', color: customName === name ? 'white' : '#00C897', padding: '3px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: '600', cursor: searching ? 'not-allowed' : 'pointer' }}>{name}</span>
                                    ))}
                                </div>
                            </div>

                            {/* 버튼 */}
                            <div className="fa4" style={{ display: 'flex', gap: '10px' }}>
                                <button onClick={handleSave} disabled={!hasNutrition} style={{ flex: 2, padding: '16px', borderRadius: '16px', background: !hasNutrition ? '#CBD5E0' : '#00C897', border: 'none', color: 'white', fontWeight: '700', fontSize: '15px', cursor: !hasNutrition ? 'not-allowed' : 'pointer', boxShadow: !hasNutrition ? 'none' : '0 4px 16px rgba(0,200,151,0.3)' }}>💾 식단에 저장</button>
                                <button onClick={handleReset} style={{ flex: 1, padding: '16px', borderRadius: '16px', background: 'white', border: '2px solid #00C897', color: '#00C897', fontWeight: '700', fontSize: '14px', cursor: 'pointer' }}>🔄 다시</button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </>
    );
}
