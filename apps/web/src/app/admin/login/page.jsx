'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Lock, ArrowLeft } from 'lucide-react';
import HuertaHogarLogo from '../../../components/HuertaHogarLogo';
import { apiFetch } from '../../../lib/api';
import { setAdminSession } from '../../../lib/auth';

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setCargando(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      setAdminSession(data);
      if (data.user.role === 'gerente') {
        router.replace('/admin/gerencia');
      } else {
        router.replace('/admin/ventas');
      }
    } catch (err) {
      setError(err.message || 'Credenciales inválidas');
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] shadow-sm p-7">
        <div className="flex justify-center mb-6">
          <HuertaHogarLogo variant="dark" />
        </div>

        <div className="text-center mb-6">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0B1F3A]/5 text-[#0B1F3A] text-xs font-bold uppercase">
            <Lock className="w-3.5 h-3.5 text-[#FF6B00]" />
            Acceso Interno
          </span>
          <h1 className="font-display font-extrabold text-2xl text-[#0B1F3A] mt-2">
            Ingresar al Panel
          </h1>
          <p className="text-xs text-[#475569] mt-1">
            Exclusivo para equipo de Ventas y Gerencia de Huerta Hogar
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#0B1F3A] mb-1">Nombre de operador</label>
            <input
              required
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Ej: usuario1"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#0B1F3A] mb-1">Contraseña / Clave</label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <button
            type="submit"
            disabled={cargando}
            className="w-full py-3 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] disabled:bg-slate-300 text-white font-display font-bold text-sm"
          >
            {cargando ? 'Verificando...' : 'Ingresar'}
          </button>
        </form>
      </div>

      <Link
        href="/"
        className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] hover:text-[#0B1F3A]"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Volver a la tienda pública
      </Link>
    </div>
  );
}
