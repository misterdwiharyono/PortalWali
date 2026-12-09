/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { LoginView, type ParentAuthResult, type TeacherAuthResult } from './components/LoginView';
import { ParentDashboard } from './components/ParentDashboard';
import { TeacherPortal } from './components/TeacherPortal';

type AuthSession = ParentAuthResult | TeacherAuthResult | null;

export default function App() {
  // Store Bearer token strictly in React memory (never localStorage/sessionStorage)
  const [session, setSession] = useState<AuthSession>(null);

  if (!session) {
    return (
      <LoginView
        onParentLogin={(res) => setSession(res)}
        onTeacherLogin={(res) => setSession(res)}
      />
    );
  }

  if (session.role === 'parent') {
    return <ParentDashboard token={session.token} onLogout={() => setSession(null)} />;
  }

  return <TeacherPortal token={session.token} onLogout={() => setSession(null)} />;
}
