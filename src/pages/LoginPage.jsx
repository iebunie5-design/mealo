import { useState } from 'react';
import { signInWithGoogle } from '../firebase';

export default function Login() {
    const [btnHover, setBtnHover] = useState(false);

    return (
        <>
            {/* 1. fade-in 애니메이션 정의 */}
            <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .mealo-fadein {
          animation: fadeIn 0.5s ease forwards;
        }
      `}</style>

            <div className="mealo-fadein" style={{
                minHeight: '100vh',
                background: '#F8F9FA',
                display: 'flex',
                flexDirection: 'column',
                fontFamily: "'Pretendard', sans-serif",
                maxWidth: '430px',
                margin: '0 auto',
            }}>

                {/* 상단 민트 그라데이션 */}
                <div style={{
                    background: 'linear-gradient(135deg, rgba(0, 200, 151, 0.5) 0%, rgba(0, 166, 126, 0.5) 100%), url("/mealo_background_clear.png")',
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    backgroundRepeat: 'no-repeat',
                    borderRadius: '0 0 40px 40px',
                    padding: '60px 30px 50px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    boxShadow: '0 8px 32px rgba(0,200,151,0.3)',
                }}>
                    <div style={{ fontSize: '64px', marginBottom: '16px' }}>🍽️</div>
                    <h1 style={{
                        color: 'white',
                        fontSize: '36px',
                        fontWeight: '800',
                        margin: 0,
                        letterSpacing: '-1px',
                    }}>밀로 MealO</h1>
                    <p style={{
                        color: 'rgba(255,255,255,0.85)',
                        fontSize: '14px',
                        marginTop: '8px',
                        letterSpacing: '1px',
                    }}>찍으면 바로, 밀로</p>
                </div>

                {/* 중간 내용 */}
                <div style={{
                    padding: '32px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '24px',
                }}>

                    {/* 서브 문구 */}
                    <p style={{
                        color: '#2D3748',
                        fontSize: '18px',
                        fontWeight: '600',
                        textAlign: 'center',
                        margin: 0,
                    }}>AI가 찰칵, 칼로리가 뚝딱 ✨</p>

                    {/* 기능 3가지 카드 */}
                    <div style={{
                        display: 'flex',
                        justifyContent: 'space-around',
                        width: '100%',
                        background: 'white',
                        borderRadius: '20px',
                        padding: '20px 16px',
                        boxShadow: '0 4px 20px rgba(0,0,0,0.08)',
                    }}>
                        {[
                            { icon: '📷', text: '사진 한 장' },
                            { icon: '⚡', text: 'AI 즉시 분석' },
                            { icon: '📊', text: '식단 관리' },
                        ].map((item) => (
                            <div key={item.text} style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: '8px',
                            }}>
                                <span style={{ fontSize: '28px' }}>{item.icon}</span>
                                <span style={{
                                    fontSize: '11px',
                                    color: '#718096',
                                    fontWeight: '500',
                                }}>{item.text}</span>
                            </div>
                        ))}
                    </div>

                    {/* 사용자/강사 선택 탭 */}
                    <div style={{
                        display: 'flex',
                        width: '100%',
                        background: '#E2E8F0',
                        borderRadius: '12px',
                        padding: '4px',
                        gap: '4px',
                    }}>
                        {['일반 사용자', 'PT·필라테스 강사'].map((label, i) => (
                            <button key={label} style={{
                                flex: 1,
                                padding: '10px',
                                borderRadius: '10px',
                                border: 'none',
                                background: i === 0 ? 'white' : 'transparent',
                                color: i === 0 ? '#00C897' : '#718096',
                                fontWeight: i === 0 ? '700' : '500',
                                fontSize: '13px',
                                cursor: 'pointer',
                                boxShadow: i === 0 ? '0 2px 8px rgba(0,0,0,0.1)' : 'none',
                            }}>{label}</button>
                        ))}
                    </div>

                    {/* 2. Google 로그인 버튼 - hover 시 배경 #00C897, 텍스트 흰색 */}
                    <button
                        onClick={signInWithGoogle}
                        onMouseEnter={() => setBtnHover(true)}
                        onMouseLeave={() => setBtnHover(false)}
                        style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '12px',
                            background: btnHover ? '#00C897' : 'white',
                            border: '2px solid #00C897',
                            borderRadius: '16px',
                            padding: '16px',
                            cursor: 'pointer',
                            boxShadow: '0 4px 16px rgba(0,200,151,0.2)',
                            fontSize: '16px',
                            fontWeight: '700',
                            color: btnHover ? 'white' : '#2D3748',
                            transition: 'background 0.2s ease, color 0.2s ease',
                        }}
                    >
                        <img
                            src="https://www.google.com/favicon.ico"
                            style={{
                                width: '20px',
                                height: '20px',
                                filter: btnHover ? 'brightness(10)' : 'none',
                                transition: 'filter 0.2s ease',
                            }}
                        />
                        Google로 시작하기
                    </button>

                    <p style={{
                        color: '#CBD5E0',
                        fontSize: '11px',
                        textAlign: 'center',
                        lineHeight: '1.6',
                    }}>
                        로그인 시 서비스 이용약관 및<br />개인정보 처리방침에 동의합니다
                    </p>
                </div>
            </div>
        </>
    );
}
