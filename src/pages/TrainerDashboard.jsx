import { useState, useEffect } from 'react';
import { auth, db } from '../firebase';
import { signOut } from 'firebase/auth';
import { collection, query, where, getDocs, orderBy, limit } from 'firebase/firestore';

// 더미 회원 데이터 (Firebase 연동 전 UI 확인용)
const DUMMY_MEMBERS = [
    { id: 'u1', name: '김지수', avatar: '👩', goal: 1800, todayCalories: 1240, status: 'good', meals: 3 },
    { id: 'u2', name: '박준혁', avatar: '👨', goal: 2200, todayCalories: 2350, status: 'over', meals: 4 },
    { id: 'u3', name: '이소연', avatar: '👩', goal: 1600, todayCalories: 420, status: 'low', meals: 1 },
    { id: 'u4', name: '최민준', avatar: '👨', goal: 2000, todayCalories: 0, status: 'none', meals: 0 },
    { id: 'u5', name: '한아름', avatar: '👩', goal: 1700, todayCalories: 1680, status: 'good', meals: 3 },
];

const STATUS_CONFIG = {
    good: { label: '정상', color: '#00C897', bg: '#F0FFF9' },
    over: { label: '초과', color: '#FF6B6B', bg: '#FFF5F5' },
    low: { label: '부족', color: '#F6AD55', bg: '#FFFAF0' },
    none: { label: '미기록', color: '#A0AEC0', bg: '#F7FAFC' },
};

export default function TrainerDashboard({ user }) {
    const [activeTab, setActiveTab] = useState('members');
    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState(null); // 선택된 회원

    const handleSignOut = async () => await signOut(auth);

    const filtered = DUMMY_MEMBERS.filter(m =>
        m.name.includes(search)
    );

    const summary = {
        total: DUMMY_MEMBERS.length,
        good: DUMMY_MEMBERS.filter(m => m.status === 'good').length,
        over: DUMMY_MEMBERS.filter(m => m.status === 'over').length,
        none: DUMMY_MEMBERS.filter(m => m.status === 'none').length,
    };

    const S = {
        wrap: {
            minHeight: '100vh', maxWidth: '430px', margin: '0 auto',
            background: '#F8F9FA', display: 'flex', flexDirection: 'column',
            fontFamily: "'Pretendard', 'Apple SD Gothic Neo', sans-serif",
        },
        card: {
            background: 'white', borderRadius: '20px',
            boxShadow: '0 4px 20px rgba(0,0,0,0.07)', padding: '20px',
        },
        navBtn: (active) => ({
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            gap: '4px', background: 'none', border: 'none', cursor: 'pointer',
            color: active ? '#667EEA' : '#CBD5E0', padding: '8px 16px',
        }),
    };

    return (
        <>
            <style>{`
        @keyframes fadeUp{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}
        .fu {animation:fadeUp 0.5s ease forwards}
        .fu2{animation:fadeUp 0.5s ease 0.1s both}
        .fu3{animation:fadeUp 0.5s ease 0.2s both}
        .member-card{transition:transform 0.15s,box-shadow 0.15s;cursor:pointer}
        .member-card:active{transform:scale(0.98)}
        .member-card:hover{box-shadow:0 6px 24px rgba(0,0,0,0.1)!important}
        .del-btn:hover{background:#FFE8E8!important}
      `}</style>

            <div style={S.wrap}>

                {/* ── 헤더 ── */}
                <div className="fu" style={{
                    background: 'linear-gradient(135deg, #667EEA 0%, #764BA2 100%)',
                    padding: '20px 20px 56px',
                    borderRadius: '0 0 36px 36px',
                    boxShadow: '0 8px 32px rgba(102,126,234,0.3)',
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                            <p style={{ color: 'rgba(255,255,255,0.75)', fontSize: '12px', margin: 0 }}>강사 대시보드 🏋️</p>
                            <h1 style={{ color: 'white', fontSize: '20px', fontWeight: '800', margin: '2px 0 0' }}>
                                {user?.displayName || '강사'}님
                            </h1>
                        </div>
                        <button onClick={handleSignOut} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white', borderRadius: '12px', padding: '8px 14px', fontSize: '12px', fontWeight: '700', cursor: 'pointer' }}>
                            로그아웃
                        </button>
                    </div>
                </div>

                {/* ── 메인 콘텐츠 ── */}
                <div style={{ padding: '0 16px 100px', marginTop: '-32px', display: 'flex', flexDirection: 'column', gap: '14px' }}>

                    {/* 요약 카드 */}
                    <div className="fu2" style={S.card}>
                        <p style={{ color: '#2D3748', fontSize: '13px', fontWeight: '800', margin: '0 0 14px' }}>오늘의 회원 현황</p>
                        <div style={{ display: 'flex', gap: '8px' }}>
                            {[
                                { label: '전체', value: summary.total, color: '#667EEA', bg: '#EEF2FF' },
                                { label: '정상', value: summary.good, color: '#00C897', bg: '#F0FFF9' },
                                { label: '초과', value: summary.over, color: '#FF6B6B', bg: '#FFF5F5' },
                                { label: '미기록', value: summary.none, color: '#A0AEC0', bg: '#F7FAFC' },
                            ].map(s => (
                                <div key={s.label} style={{ flex: 1, background: s.bg, borderRadius: '14px', padding: '12px 8px', textAlign: 'center' }}>
                                    <p style={{ color: s.color, fontSize: '22px', fontWeight: '900', margin: 0 }}>{s.value}</p>
                                    <p style={{ color: s.color, fontSize: '10px', fontWeight: '700', margin: '2px 0 0', opacity: 0.8 }}>{s.label}</p>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* 검색창 */}
                    <div className="fu3" style={{ background: 'white', borderRadius: '16px', padding: '12px 16px', boxShadow: '0 2px 12px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '16px' }}>🔍</span>
                        <input
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="회원 이름 검색..."
                            style={{ flex: 1, border: 'none', outline: 'none', fontSize: '14px', color: '#2D3748', background: 'transparent', fontFamily: 'inherit' }}
                        />
                    </div>

                    {/* 회원 목록 */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {filtered.map(member => {
                            const st = STATUS_CONFIG[member.status];
                            const pct = Math.min((member.todayCalories / member.goal) * 100, 100);
                            return (
                                <div key={member.id} className="member-card" style={{ ...S.card, padding: '16px' }} onClick={() => setSelected(selected?.id === member.id ? null : member)}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                        {/* 아바타 */}
                                        <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: st.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '26px', flexShrink: 0 }}>
                                            {member.avatar}
                                        </div>
                                        {/* 이름 + 상태 */}
                                        <div style={{ flex: 1 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                                                <p style={{ color: '#2D3748', fontSize: '15px', fontWeight: '800', margin: 0 }}>{member.name}</p>
                                                <span style={{ background: st.bg, color: st.color, fontSize: '10px', fontWeight: '700', padding: '2px 8px', borderRadius: '20px' }}>{st.label}</span>
                                            </div>
                                            <p style={{ color: '#A0AEC0', fontSize: '11px', margin: '0 0 6px' }}>식단 {member.meals}건 기록</p>
                                            {/* 칼로리 바 */}
                                            <div style={{ height: '5px', background: '#EDF2F7', borderRadius: '3px', overflow: 'hidden' }}>
                                                <div style={{ height: '100%', width: `${pct}%`, background: st.color, borderRadius: '3px', transition: 'width 1s ease' }} />
                                            </div>
                                        </div>
                                        {/* 칼로리 수치 */}
                                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                            <p style={{ color: st.color, fontSize: '16px', fontWeight: '900', margin: 0 }}>{member.todayCalories.toLocaleString()}</p>
                                            <p style={{ color: '#A0AEC0', fontSize: '10px', margin: '2px 0 0' }}>/ {member.goal.toLocaleString()} kcal</p>
                                        </div>
                                    </div>

                                    {/* 펼쳐지는 상세 */}
                                    {selected?.id === member.id && (
                                        <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid #F0F4F8' }}>
                                            <div style={{ display: 'flex', gap: '8px' }}>
                                                <button style={{ flex: 1, padding: '10px', borderRadius: '12px', background: '#EEF2FF', border: 'none', color: '#667EEA', fontSize: '12px', fontWeight: '700', cursor: 'pointer' }}>
                                                    📋 식단 보기
                                                </button>
                                                <button style={{ flex: 1, padding: '10px', borderRadius: '12px', background: '#F0FFF9', border: 'none', color: '#00C897', fontSize: '12px', fontWeight: '700', cursor: 'pointer' }}>
                                                    💬 피드백 보내기
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {filtered.length === 0 && (
                        <div style={{ textAlign: 'center', padding: '40px 0' }}>
                            <p style={{ fontSize: '36px', margin: '0 0 8px' }}>🔍</p>
                            <p style={{ color: '#A0AEC0', fontSize: '13px', margin: 0 }}>검색 결과가 없어요</p>
                        </div>
                    )}

                </div>

                {/* ── 하단 네비게이션 ── */}
                <nav style={{ position: 'fixed', bottom: 0, left: '50%', transform: 'translateX(-50%)', width: '100%', maxWidth: '430px', background: 'white', borderTop: '1px solid #F0F4F8', display: 'flex', justifyContent: 'space-around', alignItems: 'center', height: '68px', padding: '0 10px', boxShadow: '0 -4px 20px rgba(0,0,0,0.06)' }}>
                    {[
                        { id: 'members', label: '회원관리', emoji: '👥' },
                        { id: 'stats', label: '통계', emoji: '📊' },
                        { id: 'me', label: '내정보', emoji: '👤' },
                    ].map(tab => (
                        <button key={tab.id} style={S.navBtn(activeTab === tab.id)} onClick={() => setActiveTab(tab.id)}>
                            <span style={{ fontSize: '22px' }}>{tab.emoji}</span>
                            <span style={{ fontSize: '10px', fontWeight: '700' }}>{tab.label}</span>
                        </button>
                    ))}
                </nav>

            </div>
        </>
    );
}
