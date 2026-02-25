import { useState, useEffect } from 'react'
import { auth, db, googleProvider } from './firebase'
import { signInWithPopup, onAuthStateChanged, signOut } from 'firebase/auth'
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'

// 컴포넌트 임포트 (아래에서 생성 예정)
import LoginPage from './pages/LoginPage'
import UserHome from './pages/UserHome'
import TrainerDashboard from './pages/TrainerDashboard'
import FoodAnalysis from './pages/FoodAnalysis'

function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [role, setRole] = useState(null)

  useEffect(() => {
    // 개발용 우회 이벤트 리스너
    const handleDevLogin = (e) => {
      const { role } = e.detail;
      setUser({ displayName: '개발자', email: 'dev@mealo.ai', uid: 'dev-uid' });
      setRole(role);
    };

    window.addEventListener('dev-login', handleDevLogin);

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        // Firestore에서 사용자 역할 확인
        try {
          const userDoc = await getDoc(doc(db, "mealo_users", user.uid))
          if (userDoc.exists()) {
            setRole(userDoc.data().role)
          } else {
            // 신규 사용자의 경우 기본적으로 'user' 역할 부여
            const newUser = {
              name: user.displayName,
              email: user.email,
              role: 'user', // 기본값
              targetCalories: 2000,
              trainerId: null,
              createdAt: serverTimestamp()
            }
            await setDoc(doc(db, "mealo_users", user.uid), newUser)
            setRole('user')
          }
          setUser(user)
        } catch (error) {
          console.error("Firestore error (ignore if using dev mode):", error);
        }
      } else {
        setUser(null)
        setRole(null)
      }
      setLoading(false)
    })

    return () => {
      unsubscribe();
      window.removeEventListener('dev-login', handleDevLogin);
    }
  }, [])

  if (loading) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', background: '#F8F9FA' }}>
        <p style={{ color: '#00C897', fontWeight: '700', fontSize: '18px' }}>밀로 로딩 중...</p>
      </div>
    )
  }

  return (
    <Router>
      <Routes>
        <Route
          path="/"
          element={!user ? <LoginPage /> : (role === 'trainer' ? <Navigate to="/trainer" /> : <Navigate to="/home" />)}
        />
        <Route
          path="/home"
          element={user && role === 'user' ? <UserHome user={user} /> : <Navigate to="/" />}
        />
        <Route
          path="/trainer"
          element={user && role === 'trainer' ? <TrainerDashboard user={user} /> : <Navigate to="/" />}
        />
        <Route
          path="/analyze"
          element={<FoodAnalysis />}
        />
      </Routes>
    </Router>
  )
}

export default App
