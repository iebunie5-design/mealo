import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth, db } from '../firebase';
import { signOut } from 'firebase/auth';
import { collection, query, where, getDocs, doc, deleteDoc, addDoc, Timestamp } from 'firebase/firestore';

const FOOD_EMOJI = {
    kimchi: '🍲', doenjang: '🍲', sundubu: '🍲',
    bibimbap: '🍚', bokkeumbap: '🍚', ramen: '🍜',
    tteokbokki: '🌶️', samgyeopsal: '🥩', bulgogi: '🥩',
    chicken: '🍗', pizza: '🍕', jajangmyeon: '🍝',
    naengmyeon: '🍜', gimbap: '🍱', mandu: '🥟',
};

const WEEK_DAYS = ['월', '화', '수', '목', '금', '토', '일'];
const TARGET_KCAL = 2000;

export default function UserHome({ user }) {
    const [activeTab, setActiveTab] = useState('home');
    const [meals, setMeals] = useState([]);
    const [loadingMeals, setLoadingMeals] = useState(true);
    const navigate = useNavigate();

    /* ── 체중 관련 상태 ── */
    const [weightInput, setWeightInput] = useState('');
    const [weightDate, setWeightDate] = useState(new Date().toISOString().split('T')[0]);
    const [weights, setWeights] = useState([]);
    const [, setLoadingWeights] = useState(true);
    const [showWeightInput, setShowWeightInput] = useState(false);
    const [savingWeight, setSavingWeight] = useState(false);
    const [todayWeight, setTodayWeight] = useState(null);
    const [showWeightHistory, setShowWeightHistory] = useState(false);

    /* ── Firebase: 오늘 식단 불러오기 ── */
    useEffect(() => {
        if (!user?.uid) return;
        (async () => {
            try {
                const snap = await getDocs(query(collection(db, 'mealo_meals'), where('uid', '==', user.uid)));
                const s = new Date(); s.setHours(0, 0, 0, 0);
                const e = new Date(); e.setHours(23, 59, 59, 999);
                const list = snap.docs
                    .map(d => {
                        const data = d.data();
                        const dt = data.createdAt?.toDate?.() || null;
                        return {
                            id: d.id, ...data, dateObj: dt,
                            time: dt ? dt.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '방금'
                        };
                    })
                    .filter(m => m.dateObj && m.dateObj >= s && m.dateObj <= e)
                    .sort((a, b) => b.dateObj - a.dateObj);
                setMeals(list);
            } catch (err) { console.error('식단 불러오기 실패:', err); }
            finally { setLoadingMeals(false); }
        })();
    }, [user]);

    /* ── Firebase: 체중 기록 불러오기 (최근 30일) ── */
    useEffect(() => {
        if (!user?.uid) return;
        (async () => {
            try {
                const snap = await getDocs(
                    query(
                        collection(db, 'mealo_weights'),
                        where('uid', '==', user.uid)
                    )
                );
                const list = snap.docs.map(d => {
                    const data = d.data();
                    return {
                        id: d.id,
                        weight: data.weight,
                        date: data.date?.toDate?.() || new Date(),
                        dateStr: data.date?.toDate?.()
                            ? data.date.toDate().toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' })
                            : '오늘',
                    };
                }).sort((a, b) => a.date - b.date).slice(-30);
                setWeights(list);

                // 오늘 기록 확인
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const todayRecord = list.find(w => {
                    const d = new Date(w.date);
                    d.setHours(0, 0, 0, 0);
                    return d.getTime() === today.getTime();
                });
                if (todayRecord) setTodayWeight(todayRecord.weight);
            } catch (err) { console.error('체중 불러오기 실패:', err); }
            finally { setLoadingWeights(false); }
        })();
    }, [user]);

    /* ── 체중 저장 ── */
    const handleSaveWeight = async () => {
        const w = parseFloat(weightInput);
        if (!w || w < 20 || w > 300) {
            alert('올바른 체중을 입력해주세요 (20~300kg)');
            return;
        }
        setSavingWeight(true);
        try {
            const selectedDate = new Date(weightDate + 'T12:00:00');
            const docRef = await addDoc(collection(db, 'mealo_weights'), {
                uid: user.uid,
                weight: w,
                date: Timestamp.fromDate(selectedDate),
            });
            const newEntry = {
                id: docRef.id,
                weight: w,
                date: selectedDate,
                dateStr: selectedDate.toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' }),
            };
            setWeights(prev => [...prev, newEntry].sort((a, b) => a.date - b.date));
            // 오늘 날짜로 기록한 경우 todayWeight 업데이트
            const today = new Date().toISOString().split('T')[0];
            if (weightDate === today) setTodayWeight(w);
            setWeightInput('');
            setWeightDate(new Date().toISOString().split('T')[0]);
            setShowWeightInput(false);
        } catch (err) {
            console.error('체중 저장 실패:', err);
            if (err.code === 'permission-denied') {
                alert('Firestore 보안 규칙에 mealo_weights 컬렉션 권한을 추가해주세요.\n\nFirebase 콘솔 → Firestore → 규칙 탭에서 수정');
            } else {
                alert('저장 중 오류: ' + err.message);
            }
        } finally { setSavingWeight(false); }
    };

    const handleSignOut = async () => await signOut(auth);

    const handleDelete = async (mealId) => {
        if (!window.confirm('이 식단을 삭제할까요?')) return;
        try {
            await deleteDoc(doc(db, 'mealo_meals', mealId));
            setMeals(prev => prev.filter(m => m.id !== mealId));
        } catch (e) { alert('삭제 중 오류가 발생했습니다.'); }
    };

    /* ── 집계 ── */
    const totalCal = meals.reduce((s, m) => s + (m.calories || 0), 0);
    const progress = Math.min((totalCal / TARGET_KCAL) * 100, 100);
    const totalCarbs = meals.reduce((s, m) => s + (m.carbs || 0), 0);
    const totalProtein = meals.reduce((s, m) => s + (m.protein || 0), 0);
    const totalFat = meals.reduce((s, m) => s + (m.fat || 0), 0);

    /* 체중 변화 계산 */
    const weightChange = weights.length >= 2
        ? (weights[weights.length - 1].weight - weights[0].weight).toFixed(1)
        : null;
    const latestWeight = weights.length > 0 ? weights[weights.length - 1].weight : null;

    /* 주간 더미 데이터 (오늘=실제값) */
    const weekData = [1840, 2100, 1650, 1980, 2200, 1430, totalCal];
    const maxWeek = Math.max(...weekData, TARGET_KCAL);

    /* ── 스타일 ── */
    const card = { background: 'white', borderRadius: '20px', boxShadow: '0 4px 20px rgba(0,0,0,0.07)', padding: '20px' };
    const navBtn = (active) => ({ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', background: 'none', border: 'none', cursor: 'pointer', color: active ? '#00C897' : '#CBD5E0', padding: '8px 16px' });

    /* ── 체중 그래프 (SVG 라인 차트) ── */
    const WeightChart = () => {
        const data = weights.slice(-14); // 최근 14일
        if (data.length < 2) return (
            <div style={{ textAlign: 'center', padding: '24px 0' }}>
                <p style={{ fontSize: '36px', margin: '0 0 8px' }}>⚖️</p>
                <p style={{ color: '#A0AEC0', fontSize: '13px', margin: 0, fontWeight: '600' }}>2일 이상 기록하면 그래프가 나타나요</p>
            </div>
        );

        const W = 340, H = 140, PX = 32, PY = 20;
        const vals = data.map(d => d.weight);
        const minV = Math.min(...vals) - 1;
        const maxV = Math.max(...vals) + 1;
        const rangeV = maxV - minV || 1;

        const points = data.map((d, i) => ({
            x: PX + (i / (data.length - 1)) * (W - PX * 2),
            y: PY + (1 - (d.weight - minV) / rangeV) * (H - PY * 2),
            ...d,
        }));

        const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
        const areaPath = `${linePath} L${points[points.length - 1].x},${H - PY} L${points[0].x},${H - PY} Z`;

        return (
            <svg viewBox={`0 0 ${W} ${H + 20}`} style={{ width: '100%', height: 'auto' }}>
                {/* 배경 가이드라인 */}
                {[0, 0.5, 1].map(r => {
                    const y = PY + (1 - r) * (H - PY * 2);
                    const val = (minV + r * rangeV).toFixed(1);
                    return (
                        <g key={r}>
                            <line x1={PX} y1={y} x2={W - PX} y2={y} stroke="#EDF2F7" strokeWidth="1" />
                            <text x={PX - 4} y={y + 3} textAnchor="end" fontSize="8" fill="#A0AEC0">{val}</text>
                        </g>
                    );
                })}

                {/* 영역 채우기 */}
                <path d={areaPath} fill="url(#weightGradient)" />
                <defs>
                    <linearGradient id="weightGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#00C897" stopOpacity="0.25" />
                        <stop offset="100%" stopColor="#00C897" stopOpacity="0.02" />
                    </linearGradient>
                </defs>

                {/* 라인 */}
                <path d={linePath} fill="none" stroke="#00C897" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

                {/* 데이터 포인트 */}
                {points.map((p, i) => (
                    <g key={i}>
                        <circle cx={p.x} cy={p.y} r={i === points.length - 1 ? 5 : 3}
                            fill={i === points.length - 1 ? '#00C897' : 'white'}
                            stroke="#00C897" strokeWidth="2" />
                        {/* 처음, 마지막, 그리고 5개 간격으로 날짜 표시 */}
                        {(i === 0 || i === points.length - 1 || (data.length > 7 && i % 3 === 0)) && (
                            <text x={p.x} y={H + 10} textAnchor="middle" fontSize="8" fill="#A0AEC0">
                                {p.dateStr}
                            </text>
                        )}
                        {/* 마지막 포인트에 체중 표시 */}
                        {i === points.length - 1 && (
                            <text x={p.x} y={p.y - 10} textAnchor="middle" fontSize="10" fill="#00C897" fontWeight="700">
                                {p.weight}kg
                            </text>
                        )}
                    </g>
                ))}
            </svg>
        );
    };

    /* ── 탭 화면: 통계 ── */
    const StatsTab = () => (
        <div style={{ padding: '0 16px 100px', marginTop: '-32px', display: 'flex', flexDirection: 'column', gap: '14px' }}>

            {/* 체중 변화 그래프 */}
            <div style={{ ...card }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <p style={{ color: '#2D3748', fontSize: '13px', fontWeight: '800', margin: 0 }}>체중 변화 ⚖️</p>
                    {weightChange !== null && (
                        <span style={{
                            fontSize: '12px', fontWeight: '700',
                            color: parseFloat(weightChange) > 0 ? '#FF6B6B' : parseFloat(weightChange) < 0 ? '#00C897' : '#A0AEC0',
                            background: parseFloat(weightChange) > 0 ? '#FFF5F5' : parseFloat(weightChange) < 0 ? '#F0FFF9' : '#F7FAFC',
                            padding: '4px 10px', borderRadius: '20px',
                        }}>
                            {parseFloat(weightChange) > 0 ? '▲' : parseFloat(weightChange) < 0 ? '▼' : '─'} {Math.abs(parseFloat(weightChange))}kg
                        </span>
                    )}
                </div>
                <WeightChart />
            </div>

            {/* 주간 바 차트 */}
            <div style={{ ...card }}>
                <p style={{ color: '#2D3748', fontSize: '13px', fontWeight: '800', margin: '0 0 16px' }}>이번주 칼로리 🗓️</p>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '120px' }}>
                    {WEEK_DAYS.map((day, i) => {
                        const h = Math.round((weekData[i] / maxWeek) * 100);
                        const isToday = i === 6;
                        const isOver = weekData[i] > TARGET_KCAL;
                        const color = isOver ? '#FF6B6B' : (isToday ? '#00C897' : '#667EEA');
                        return (
                            <div key={day} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                                <p style={{ color, fontSize: '8px', fontWeight: '800', margin: 0 }}>{weekData[i] > 0 ? weekData[i].toLocaleString() : ''}</p>
                                <div style={{ width: '100%', height: '80px', display: 'flex', alignItems: 'flex-end' }}>
                                    <div style={{ width: '100%', height: `${h}%`, background: color, borderRadius: '5px 5px 0 0', opacity: isToday ? 1 : 0.65, transition: 'height 1s ease', minHeight: weekData[i] > 0 ? '4px' : 0 }} />
                                </div>
                                <p style={{ color: isToday ? '#00C897' : '#A0AEC0', fontSize: '11px', fontWeight: isToday ? '800' : '600', margin: 0 }}>{day}</p>
                            </div>
                        );
                    })}
                </div>
                <p style={{ color: '#A0AEC0', fontSize: '11px', margin: '10px 0 0', textAlign: 'right' }}>목표: {TARGET_KCAL.toLocaleString()} kcal</p>
            </div>

            {/* 주간 평균 */}
            <div style={{ ...card }}>
                <p style={{ color: '#2D3748', fontSize: '13px', fontWeight: '800', margin: '0 0 14px' }}>주간 평균</p>
                {[
                    { label: '평균 칼로리', value: `${Math.round(weekData.filter(v => v > 0).reduce((a, b) => a + b, 0) / weekData.filter(v => v > 0).length).toLocaleString()} kcal`, color: '#00C897' },
                    { label: '목표 달성일', value: `${weekData.filter(v => v > 0 && v <= TARGET_KCAL).length}일 / 7일`, color: '#667EEA' },
                    { label: '초과 섭취일', value: `${weekData.filter(v => v > TARGET_KCAL).length}일`, color: '#FF6B6B' },
                ].map(s => (
                    <div key={s.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid #F0F4F8' }}>
                        <p style={{ color: '#718096', fontSize: '13px', margin: 0 }}>{s.label}</p>
                        <p style={{ color: s.color, fontSize: '15px', fontWeight: '800', margin: 0 }}>{s.value}</p>
                    </div>
                ))}
            </div>
        </div>
    );

    /* ── 탭 화면: 내정보 ── */
    const MeTab = () => (
        <div style={{ padding: '0 16px 100px', marginTop: '-32px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ ...card }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '20px' }}>
                    <div style={{ width: '60px', height: '60px', borderRadius: '18px', background: '#F0FFF9', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '32px', flexShrink: 0 }}>
                        {user?.photoURL ? <img src={user.photoURL} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : '👤'}
                    </div>
                    <div>
                        <p style={{ color: '#2D3748', fontSize: '16px', fontWeight: '800', margin: 0 }}>{user?.displayName || '사용자'}</p>
                        <p style={{ color: '#A0AEC0', fontSize: '12px', margin: '2px 0 0' }}>{user?.email}</p>
                    </div>
                </div>
                {[
                    { label: '오늘 섭취', value: `${totalCal.toLocaleString()} kcal` },
                    { label: '목표 칼로리', value: `${TARGET_KCAL.toLocaleString()} kcal` },
                    { label: '기록한 식단', value: `${meals.length}건` },
                    { label: '현재 체중', value: latestWeight ? `${latestWeight} kg` : '미기록' },
                    { label: '체중 변화', value: weightChange !== null ? `${parseFloat(weightChange) > 0 ? '+' : ''}${weightChange} kg` : '데이터 부족' },
                    { label: '체중 기록수', value: `${weights.length}회` },
                ].map(item => (
                    <div key={item.label} style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid #F0F4F8' }}>
                        <p style={{ color: '#718096', fontSize: '13px', margin: 0 }}>{item.label}</p>
                        <p style={{ color: '#2D3748', fontSize: '13px', fontWeight: '700', margin: 0 }}>{item.value}</p>
                    </div>
                ))}
            </div>
            <button onClick={handleSignOut} style={{ padding: '16px', borderRadius: '16px', background: '#FFF5F5', border: 'none', color: '#FF6B6B', fontSize: '14px', fontWeight: '800', cursor: 'pointer' }}>
                로그아웃
            </button>
        </div>
    );

    /* ── 탭 화면: 홈 ── */
    const HomeTab = () => (
        <div style={{ padding: '0 16px 100px', marginTop: '-32px', display: 'flex', flexDirection: 'column', gap: '14px' }}>

            {/* 칼로리 카드 */}
            <div style={{ ...card }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                        <p style={{ color: '#718096', fontSize: '12px', margin: '0 0 4px', fontWeight: '600' }}>오늘의 섭취 칼로리</p>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                            <span style={{ color: '#00C897', fontSize: '36px', fontWeight: '900', lineHeight: 1 }}>{totalCal.toLocaleString()}</span>
                            <span style={{ color: '#CBD5E0', fontSize: '15px', fontWeight: '700' }}>/ {TARGET_KCAL.toLocaleString()} kcal</span>
                        </div>
                    </div>
                    {/* 원형 진행률 */}
                    <div style={{ position: 'relative', width: '56px', height: '56px' }}>
                        <svg viewBox="0 0 56 56" style={{ transform: 'rotate(-90deg)', width: '56px', height: '56px' }}>
                            <circle cx="28" cy="28" r="22" fill="none" stroke="#E2E8F0" strokeWidth="5" />
                            <circle cx="28" cy="28" r="22" fill="none" stroke="#00C897" strokeWidth="5"
                                strokeDasharray={`${2 * Math.PI * 22}`}
                                strokeDashoffset={`${2 * Math.PI * 22 * (1 - progress / 100)}`}
                                strokeLinecap="round"
                                style={{ transition: 'stroke-dashoffset 1.2s ease' }}
                            />
                        </svg>
                        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: '800', color: '#00C897' }}>{Math.round(progress)}%</div>
                    </div>
                </div>
                <div style={{ marginTop: '16px', height: '8px', background: '#EDF2F7', borderRadius: '4px', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${progress}%`, background: 'linear-gradient(90deg,#00C897,#00E5A6)', borderRadius: '4px', transition: 'width 1.2s ease' }} />
                </div>
                <p style={{ color: '#A0AEC0', fontSize: '11px', margin: '8px 0 0', textAlign: 'right' }}>{Math.max(TARGET_KCAL - totalCal, 0).toLocaleString()} kcal 남음</p>
            </div>

            {/* 오늘의 체중 카드 */}
            <div style={{ ...card, padding: '16px 20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#F0FFF9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px' }}>⚖️</div>
                        <div>
                            <p style={{ color: '#718096', fontSize: '11px', margin: 0, fontWeight: '600' }}>오늘의 체중</p>
                            {todayWeight ? (
                                <p style={{ color: '#2D3748', fontSize: '20px', fontWeight: '900', margin: '2px 0 0' }}>
                                    {todayWeight}<span style={{ fontSize: '13px', color: '#A0AEC0', fontWeight: '600' }}> kg</span>
                                </p>
                            ) : (
                                <p style={{ color: '#A0AEC0', fontSize: '13px', margin: '2px 0 0', fontWeight: '600' }}>아직 기록 전</p>
                            )}
                        </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {weightChange !== null && (
                            <span style={{
                                fontSize: '11px', fontWeight: '700',
                                color: parseFloat(weightChange) > 0 ? '#FF6B6B' : parseFloat(weightChange) < 0 ? '#00C897' : '#A0AEC0',
                            }}>
                                {parseFloat(weightChange) > 0 ? '▲' : parseFloat(weightChange) < 0 ? '▼' : '─'}{Math.abs(parseFloat(weightChange))}kg
                            </span>
                        )}
                        <button
                            onClick={() => setShowWeightInput(!showWeightInput)}
                            style={{
                                width: '36px', height: '36px', borderRadius: '10px',
                                background: todayWeight ? '#F7FAFC' : '#00C897',
                                border: 'none', color: todayWeight ? '#A0AEC0' : 'white',
                                fontSize: '16px', cursor: 'pointer',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}
                        >
                            {todayWeight ? '✏️' : '+'}
                        </button>
                    </div>
                </div>

                {/* 체중 입력 폼 */}
                {showWeightInput && (
                    <div style={{
                        marginTop: '14px', paddingTop: '14px',
                        borderTop: '1px solid #EDF2F7',
                        display: 'flex', flexDirection: 'column', gap: '10px',
                    }}>
                        {/* 날짜 선택 */}
                        <input
                            type="date"
                            value={weightDate}
                            max={new Date().toISOString().split('T')[0]}
                            onChange={e => setWeightDate(e.target.value)}
                            style={{
                                width: '100%', padding: '10px 14px',
                                borderRadius: '12px', border: '2px solid #E2E8F0',
                                fontSize: '14px', fontWeight: '600',
                                outline: 'none', color: '#2D3748',
                                background: '#F8F9FA',
                            }}
                            onFocus={e => e.target.style.borderColor = '#00C897'}
                            onBlur={e => e.target.style.borderColor = '#E2E8F0'}
                        />
                        {/* 체중 + 기록 버튼 */}
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <input
                                type="number"
                                step="0.1"
                                placeholder="체중 (kg)"
                                value={weightInput}
                                onChange={e => setWeightInput(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && handleSaveWeight()}
                                style={{
                                    flex: 1, padding: '10px 14px',
                                    borderRadius: '12px', border: '2px solid #E2E8F0',
                                    fontSize: '15px', fontWeight: '700',
                                    outline: 'none', color: '#2D3748',
                                    textAlign: 'center',
                                }}
                                onFocus={e => e.target.style.borderColor = '#00C897'}
                                onBlur={e => e.target.style.borderColor = '#E2E8F0'}
                                autoFocus
                            />
                            <button
                                onClick={handleSaveWeight}
                                disabled={savingWeight}
                                style={{
                                    padding: '10px 18px', borderRadius: '12px',
                                    background: '#00C897', border: 'none',
                                    color: 'white', fontSize: '13px', fontWeight: '700',
                                    cursor: savingWeight ? 'not-allowed' : 'pointer',
                                    opacity: savingWeight ? 0.6 : 1,
                                    whiteSpace: 'nowrap',
                                }}
                            >
                                {savingWeight ? '저장중...' : '기록'}
                            </button>
                        </div>
                    </div>
                )}

                {/* 최근 체중 기록 - 토글 */}
                {weights.length > 0 && (
                    <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid #EDF2F7' }}>
                        <button
                            onClick={() => setShowWeightHistory(!showWeightHistory)}
                            style={{
                                width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                background: 'none', border: 'none', cursor: 'pointer', padding: '0',
                            }}
                        >
                            <span style={{ color: '#718096', fontSize: '11px', fontWeight: '700' }}>최근 기록 ({weights.length}회)</span>
                            <span style={{ color: '#A0AEC0', fontSize: '12px', transition: 'transform 0.2s', transform: showWeightHistory ? 'rotate(180deg)' : 'rotate(0)' }}>▼</span>
                        </button>
                        {showWeightHistory && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' }}>
                                {weights.slice(-5).reverse().map((w, i) => {
                                    const idx = weights.length - 1 - i;
                                    const prev = idx > 0 ? weights[idx - 1].weight : null;
                                    const diff = prev ? (w.weight - prev).toFixed(1) : null;
                                    return (
                                        <div key={w.id} style={{
                                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                            padding: '8px 12px', borderRadius: '10px',
                                            background: i === 0 ? '#F0FFF9' : '#F8F9FA',
                                        }}>
                                            <span style={{ color: '#718096', fontSize: '12px', fontWeight: '600' }}>{w.dateStr}</span>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                {diff !== null && (
                                                    <span style={{
                                                        fontSize: '10px', fontWeight: '700',
                                                        color: parseFloat(diff) > 0 ? '#FF6B6B' : parseFloat(diff) < 0 ? '#00C897' : '#A0AEC0',
                                                    }}>
                                                        {parseFloat(diff) > 0 ? '+' : ''}{diff}
                                                    </span>
                                                )}
                                                <span style={{
                                                    color: i === 0 ? '#00C897' : '#2D3748',
                                                    fontSize: '14px', fontWeight: '800',
                                                }}>{w.weight} kg</span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* 빠른 실행 */}
            <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={() => navigate('/analyze')} style={{ flex: 1, padding: '18px 12px', borderRadius: '18px', background: 'linear-gradient(135deg, rgba(0, 200, 151, 0.85), rgba(0, 166, 126, 0.85)), url("/mealo_background_clear.png")', backgroundSize: 'cover', backgroundPosition: 'center', border: 'none', color: 'white', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', boxShadow: '0 4px 18px rgba(0,200,151,0.3)' }}>
                    <span style={{ fontSize: '28px' }}>📸</span>
                    <span style={{ fontSize: '13px', fontWeight: '800' }}>AI 음식 분석</span>
                    <span style={{ fontSize: '10px', opacity: 0.8 }}>사진 찍고 칼로리 확인</span>
                </button>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
                    <button onClick={() => setActiveTab('stats')} style={{ flex: 1, padding: '12px', borderRadius: '16px', background: 'white', border: '2px solid #F0FFF9', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', boxShadow: '0 2px 10px rgba(0,0,0,0.06)' }}>
                        <span style={{ fontSize: '22px' }}>📊</span>
                        <div style={{ textAlign: 'left' }}><p style={{ fontSize: '12px', fontWeight: '800', color: '#2D3748', margin: 0 }}>분석 리포트</p><p style={{ fontSize: '10px', color: '#A0AEC0', margin: 0 }}>주간 통계 보기</p></div>
                    </button>
                    <button style={{ flex: 1, padding: '12px', borderRadius: '16px', background: 'white', border: '2px solid #FFF5F5', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', boxShadow: '0 2px 10px rgba(0,0,0,0.06)' }}>
                        <span style={{ fontSize: '22px' }}>🎯</span>
                        <div style={{ textAlign: 'left' }}><p style={{ fontSize: '12px', fontWeight: '800', color: '#2D3748', margin: 0 }}>목표 설정</p><p style={{ fontSize: '10px', color: '#A0AEC0', margin: 0 }}>목표 칼로리</p></div>
                    </button>
                </div>
            </div>

            {/* 영양소 요약 */}
            <div style={{ ...card, padding: '16px 20px' }}>
                <p style={{ color: '#2D3748', fontSize: '13px', fontWeight: '800', margin: '0 0 12px' }}>오늘의 영양소</p>
                <div style={{ display: 'flex', gap: '8px' }}>
                    {[{ label: '탄수화물', value: totalCarbs, total: 250, color: '#667EEA' }, { label: '단백질', value: totalProtein, total: 120, color: '#00C897' }, { label: '지방', value: totalFat, total: 65, color: '#FF6B6B' }].map(n => (
                        <div key={n.label} style={{ flex: 1, textAlign: 'center' }}>
                            <p style={{ color: n.color, fontSize: '18px', fontWeight: '900', margin: 0 }}>{n.value}</p>
                            <div style={{ height: '4px', background: '#EDF2F7', borderRadius: '2px', margin: '6px 0 4px', overflow: 'hidden' }}>
                                <div style={{ height: '100%', width: `${Math.min((n.value / n.total) * 100, 100)}%`, background: n.color, borderRadius: '2px', transition: 'width 1s ease' }} />
                            </div>
                            <p style={{ color: '#A0AEC0', fontSize: '10px', margin: 0, fontWeight: '600' }}>{n.label}</p>
                        </div>
                    ))}
                </div>
            </div>

            {/* 오늘 식단 기록 */}
            <div style={{ ...card }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                    <p style={{ color: '#2D3748', fontSize: '13px', fontWeight: '800', margin: 0 }}>오늘 먹은 것들</p>
                    <span style={{ color: '#00C897', fontSize: '11px', fontWeight: '700' }}>{meals.length}건</span>
                </div>

                {loadingMeals ? (
                    <p style={{ color: '#A0AEC0', fontSize: '13px', textAlign: 'center', padding: '20px 0', margin: 0 }}>불러오는 중...</p>
                ) : meals.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '24px 0' }}>
                        <p style={{ fontSize: '36px', margin: '0 0 8px' }}>🍽️</p>
                        <p style={{ color: '#A0AEC0', fontSize: '13px', margin: 0, fontWeight: '600' }}>오늘 기록된 식단이 없어요</p>
                        <button onClick={() => navigate('/analyze')} style={{ marginTop: '12px', padding: '8px 20px', borderRadius: '20px', background: '#00C897', border: 'none', color: 'white', fontSize: '12px', fontWeight: '700', cursor: 'pointer' }}>
                            📸 음식 추가하기
                        </button>
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {meals.map(meal => (
                            <div key={meal.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px', borderRadius: '14px', background: '#F8F9FA' }}>
                                <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', flexShrink: 0 }}>
                                    {FOOD_EMOJI[meal.key] || '🍽️'}
                                </div>
                                <div style={{ flex: 1 }}>
                                    <p style={{ color: '#2D3748', fontSize: '14px', fontWeight: '700', margin: 0 }}>{meal.name}</p>
                                    <p style={{ color: '#A0AEC0', fontSize: '11px', margin: '2px 0 0' }}>{meal.time}</p>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <div style={{ textAlign: 'right' }}>
                                        <p style={{ color: '#00C897', fontSize: '15px', fontWeight: '800', margin: 0 }}>{meal.calories}</p>
                                        <p style={{ color: '#A0AEC0', fontSize: '10px', margin: '1px 0 0' }}>kcal</p>
                                    </div>
                                    <button onClick={() => handleDelete(meal.id)} style={{ width: '28px', height: '28px', borderRadius: '8px', background: '#FFF5F5', border: 'none', color: '#FF6B6B', fontSize: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>✕</button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );

    /* ── 렌더 ── */
    return (
        <>
            <style>{`
                @keyframes fadeUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:translateY(0)}}
                .fab-btn:hover{transform:scale(1.08)!important;box-shadow:0 8px 28px rgba(0,200,151,0.45)!important}
                .fab-btn{transition:transform 0.2s,box-shadow 0.2s}
            `}</style>
            <div style={{ minHeight: '100vh', maxWidth: '430px', margin: '0 auto', background: '#F8F9FA', display: 'flex', flexDirection: 'column', fontFamily: "'Pretendard','Apple SD Gothic Neo',sans-serif" }}>

                {/* 헤더 */}
                <div style={{
                    background: 'linear-gradient(135deg, rgba(0, 200, 151, 0.8) 0%, rgba(0, 166, 126, 0.8) 100%), url("/mealo_header_bg.png")',
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    backgroundRepeat: 'no-repeat',
                    padding: '20px 20px 56px',
                    borderRadius: '0 0 36px 36px',
                    boxShadow: '0 8px 32px rgba(0,200,151,0.25)'
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                            <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: '12px', margin: 0 }}>안녕하세요 👋</p>
                            <h1 style={{ color: 'white', fontSize: '20px', fontWeight: '800', margin: '2px 0 0' }}>{user?.displayName || '사용자'}님</h1>
                        </div>
                        <button onClick={handleSignOut} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white', borderRadius: '12px', padding: '8px 14px', fontSize: '12px', fontWeight: '700', cursor: 'pointer' }}>로그아웃</button>
                    </div>
                </div>

                {/* 탭 콘텐츠 */}
                {activeTab === 'stats' ? <StatsTab /> : activeTab === 'me' ? <MeTab /> : <HomeTab />}

                {/* 하단 네비게이션 */}
                <nav style={{ position: 'fixed', bottom: 0, left: '50%', transform: 'translateX(-50%)', width: '100%', maxWidth: '430px', background: 'white', borderTop: '1px solid #F0F4F8', display: 'flex', justifyContent: 'space-around', alignItems: 'center', height: '68px', boxShadow: '0 -4px 20px rgba(0,0,0,0.06)' }}>
                    {[{ id: 'home', label: '홈', emoji: '🏠' }, { id: 'stats', label: '통계', emoji: '📊' }, { id: 'me', label: '내정보', emoji: '👤' }].map(tab => (
                        <button key={tab.id} style={navBtn(activeTab === tab.id)} onClick={() => setActiveTab(tab.id)}>
                            <span style={{ fontSize: '22px' }}>{tab.emoji}</span>
                            <span style={{ fontSize: '10px', fontWeight: '700' }}>{tab.label}</span>
                        </button>
                    ))}
                </nav>

                {/* FAB - 카메라 버튼 (항상 고정, 네비 위에 표시) */}
                {activeTab === 'home' && (
                    <button
                        className="fab-btn"
                        onClick={() => navigate('/analyze')}
                        style={{
                            position: 'fixed',
                            bottom: '84px',
                            right: 'calc(50% - 195px)',
                            width: '60px',
                            height: '60px',
                            borderRadius: '50%',
                            background: 'linear-gradient(135deg,#00C897,#00A67E)',
                            border: '3px solid white',
                            color: 'white',
                            fontSize: '26px',
                            cursor: 'pointer',
                            boxShadow: '0 6px 24px rgba(0,200,151,0.5)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            zIndex: 9999,
                            pointerEvents: 'auto',
                        }}
                    >
                        📸
                    </button>
                )}

            </div>
        </>
    );
}
