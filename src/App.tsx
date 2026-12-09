/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { ParentDashboard } from './components/ParentDashboard';
import { TeacherPortal } from './components/TeacherPortal';
import { auth } from './firebase';
import {
  checkIsTeacherUser,
  getLinkedParentNis,
  unlinkParentChild,
} from './services/firestoreSchool';

type ResolvedSession =
  | { kind: 'loading' }
  | { kind: 'login'; user: User | null }
  | { kind: 'teacher'; user: User }
  | { kind: 'parent'; user: User; nis: string };

function AppContent() {
  const [session, setSession] = useState<ResolvedSession>({ kind: 'loading' });

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;
      if (!currentUser) {
        setSession({ kind: 'login', user: null });
        return;
      }

      setSession({ kind: 'loading' });
      try {
        const isTeacher = await checkIsTeacherUser(currentUser);
        if (!active) return;
        if (isTeacher) {
          setSession({ kind: 'teacher', user: currentUser });
          return;
        }

        const linkedNis = await getLinkedParentNis(currentUser.uid);
        if (!active) return;
        if (linkedNis) {
          setSession({ kind: 'parent', user: currentUser, nis: linkedNis });
        } else {
          setSession({ kind: 'login', user: currentUser });
        }
      } catch (err) {
        console.error('Failed to resolve user role:', err);
        if (active) {
          setSession({ kind: 'login', user: currentUser });
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function handleLogout() {
    await signOut(auth);
    setSession({ kind: 'login', user: null });
  }

  async function handleSwitchChild() {
    if (session.kind !== 'parent') return;
    const currentUser = session.user;
    await unlinkParentChild(currentUser.uid);
    setSession({ kind: 'login', user: currentUser });
  }

  if (session.kind === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
          <div className="h-5 w-32 bg-slate-200 rounded mx-auto animate-pulse" />
          <div className="h-3 w-48 bg-slate-100 rounded mx-auto animate-pulse" />
        </div>
      </div>
    );
  }

  if (session.kind === 'teacher') {
    return <TeacherPortal user={session.user} onLogout={handleLogout} />;
  }

  if (session.kind === 'parent') {
    return (
      <ParentDashboard
        user={session.user}
        nis={session.nis}
        onSwitchChild={handleSwitchChild}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <LoginView
      user={session.user}
      onParentLinked={(nis) => {
        if (session.user) {
          setSession({ kind: 'parent', user: session.user, nis });
        }
      }}
      onTeacherAuthenticated={(user) => {
        setSession({ kind: 'teacher', user });
      }}
      onLogout={handleLogout}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
