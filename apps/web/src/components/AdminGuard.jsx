'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getAdminSession, clearAdminSession } from '../lib/auth';
import { apiFetch } from '../lib/api';
import AdminNavbar from './AdminNavbar';

export default function AdminGuard({ allowedRoles = ['vendedor', 'gerente'], children }) {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('checking'); // 'checking' | 'ok' | 'forbidden'

  useEffect(() => {
    const session = getAdminSession();
    if (!session?.token) {
      router.replace('/admin/login');
      return;
    }

    apiFetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((me) => {
        if (!allowedRoles.includes(me.role)) {
          setUser(me);
          setStatus('forbidden');
          setTimeout(() => router.replace('/admin/ventas'), 1400);
          return;
        }
        setUser(me);
        setStatus('ok');
      })
      .catch(() => {
        clearAdminSession();
        router.replace('/admin/login');
      });
  }, [router]);

  if (status === 'checking') {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center text-sm font-semibold text-[#475569]">
        Verificando acceso al panel...
      </div>
    );
  }

  if (status === 'forbidden') {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 max-w-md text-center">
          <div className="font-display font-bold text-lg text-[#0B1F3A]">Acceso solo para Gerencia</div>
          <p className="text-sm text-[#475569] mt-2">
            Tu perfil de <strong>Vendedor</strong> no tiene permisos para esta vista. Redirigiendo a Ventas...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA]">
      <AdminNavbar user={user} />
      {children}
    </div>
  );
}
