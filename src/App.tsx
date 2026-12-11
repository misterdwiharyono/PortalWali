/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { onIdTokenChanged, signInAnonymously, signOut, type User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { ParentDashboard } from './components/ParentDashboard';
import { TeacherPortal } from './components/TeacherPortal';
import { auth } from './firebase';
import {
  checkIsTeacherUser,
  getLinkedParentNis,
  unlinkParentChild,
  verifyAndLinkChildWithCode,
} from './services/firestoreSchool';

type ResolvedSession =
  | { kind: 'loading' }
  | { kind: 'login'; user: User | null }
  | { kind: 'teacher'; user: User }
  | { kind: 'parent'; user: User; nis: string };

function AppContent() {
  const [session, setSession] = useState<ResolvedSession>({ kind: 'loading' });
  const [revokedNotice, setRevokedNotice] = useState<string | null>(null);
  const [teacherSessionNotice, setTeacherSessionNotice] = useState<string | null>(null);
  const linkingParentRef = useRef(false);
  const signingOutRef = useRef(false);
  const currentKindRef = useRef<ResolvedSession['kind']>('loading');
  const currentUidRef = useRef<string | null>(null);
  currentKindRef.current = session.kind;
  currentUidRef.current =
    session.kind === 'teacher' || session.kind === 'parent'
      ? session.user.uid
      : session.kind === 'login'
      ? session.user?.uid ?? null
      : null;

  useEffect(() => {
    let active = true;
    const unsubscribe = onIdTokenChanged(auth, async (currentUser) => {
      if (!active || linkingParentRef.current || signingOutRef.current) return;
      if (!currentUser) {
        setSession({ kind: 'login', user: null });
        return;
      }

      const sameActiveSession =
        (currentKindRef.current === 'teacher' || currentKindRef.current === 'parent') &&
        currentUidRef.current === currentUser.uid;

      if (currentKindRef.current !== 'login' && !sameActiveSession) {
        setSession({ kind: 'loading' });
      }
      try {
        const isTeacher = await checkIsTeacherUser(currentUser);
        if (!active || signingOutRef.current) return;
        if (isTeacher) {
          setRevokedNotice(null);
          setTeacherSessionNotice(null);
          setSession({ kind: 'teacher', user: currentUser });
          return;
        }

        const linkedNis = await getLinkedParentNis(currentUser.uid);
        if (!active || signingOutRef.current) return;
        if (linkedNis) {
          setRevokedNotice(null);
          setTeacherSessionNotice(null);
          setSession({ kind: 'parent', user: currentUser, nis: linkedNis });
        } else {
          setSession({
            kind: 'login',
            user: currentUser.isAnonymous ? null : currentUser,
          });
        }
      } catch (err) {
        console.error('Failed to resolve user role:', err);
        if (active) {
          setSession({
            kind: 'login',
            user: currentUser.isAnonymous ? null : currentUser,
          });
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function handleParentCredentialLogin(nis: string, accessCode: string) {
    linkingParentRef.current = true;
    setRevokedNotice(null);
    setTeacherSessionNotice(null);
    try {
      if (auth.currentUser && !auth.currentUser.isAnonymous) {
        await signOut(auth);
      }

      let activeUser = auth.currentUser;
      if (!activeUser) {
        try {
          const cred = await signInAnonymously(auth);
          activeUser = cred.user;
        } catch (err) {
          const code = (err as { code?: string })?.code ?? '';
          if (
            code === 'auth/operation-not-allowed' ||
            code === 'auth/admin-restricted-operation'
          ) {
            throw new Error(
              'Metode login "Anonymous" belum diaktifkan di Firebase Console, sehingga login orang tua tanpa Google belum dapat dijalankan.',
            );
          }
          if (code === 'auth/network-request-failed') {
            throw new Error('Koneksi internet bermasalah saat menghubungi server autentikasi.');
          }
          throw new Error('Gagal membuat sesi aman ke server. Coba lagi beberapa saat.');
        }
      }

      const linkedNis = await verifyAndLinkChildWithCode(
        activeUser.uid,
        nis,
        accessCode,
      );
      setSession({ kind: 'parent', user: activeUser, nis: linkedNis });
    } finally {
      linkingParentRef.current = false;
    }
  }

  async function handleLogout() {
    signingOutRef.current = true;
    setRevokedNotice(null);
    setTeacherSessionNotice(null);
    setSession({ kind: 'login', user: null });
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    try {
      await signOut(auth);
    } finally {
      signingOutRef.current = false;
    }
  }

  async function handleSwitchChild() {
    if (session.kind !== 'parent') return;
    const uid = session.user.uid;
    setRevokedNotice(null);
    setTeacherSessionNotice(null);
    setSession({ kind: 'login', user: null });
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    try {
      await unlinkParentChild(uid);
    } catch {
      // Ignore cleanup error if link already invalidated
    }
  }

  const handleParentAccessRevoked = useCallback(async () => {
    const current = auth.currentUser;
    setRevokedNotice(
      'Kode unik anak telah diperbarui oleh wali kelas. Silakan masuk ulang menggunakan NIS dan kode unik terbaru.',
    );
    setSession({ kind: 'login', user: null });
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    if (current) {
      try {
        await unlinkParentChild(current.uid);
      } catch {
        // Ignore cleanup error
      }
    }
  }, []);

  const handleTeacherSessionInvalidated = useCallback(async () => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setTeacherSessionNotice(
      'Sesi Wali Kelas berakhir atau diperbarui dari tab/perangkat lain. Silakan login kembali.',
    );
    setSession({ kind: 'login', user: null });
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    try {
      await signOut(auth);
    } catch {
      // Ignore cleanup sign-out errors
    } finally {
      signingOutRef.current = false;
    }
  }, []);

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
    return (
      <TeacherPortal
        user={session.user}
        onLogout={handleLogout}
        onSessionInvalidated={handleTeacherSessionInvalidated}
      />
    );
  }

  if (session.kind === 'parent') {
    return (
      <ParentDashboard
        user={session.user}
        nis={session.nis}
        onSwitchChild={handleSwitchChild}
        onAccessRevoked={handleParentAccessRevoked}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <LoginView
      teacherUser={session.user}
      parentNotice={revokedNotice}
      teacherSessionNotice={teacherSessionNotice}
      onParentLogin={handleParentCredentialLogin}
      onTeacherAuthenticated={(user) => {
        setRevokedNotice(null);
        setTeacherSessionNotice(null);
        setSession({ kind: 'teacher', user });
      }}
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
