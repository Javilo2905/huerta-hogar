'use client';

import { useEffect, useState } from 'react';
import { Users, PlusCircle, KeyRound, Power, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { getAdminSession } from '../lib/auth';

export default function OperatorsManager() {
  const [operadores, setOperadores] = useState([]);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ username: '', password: '', role: 'ventas' });
  const [editingPassId, setEditingPassId] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const session = getAdminSession();
  const currentUsername = String(session?.user?.username || session?.user?.email || '').toLowerCase();

  async function cargarOperadores() {
    try {
      const list = await apiFetch('/api/operadores');
      setOperadores(list);
    } catch (e) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    cargarOperadores();
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    setErr('');
    try {
      await apiFetch('/api/operadores', {
        method: 'POST',
        body: JSON.stringify({
          username: form.username.trim(),
          password: form.password,
          role: form.role,
        }),
      });
      setMsg(`Operador "${form.username.trim()}" creado correctamente.`);
      setForm({ username: '', password: '', role: 'ventas' });
      setShowNew(false);
      cargarOperadores();
    } catch (e) {
      setErr(e.message || 'No se pudo crear el operador');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(op) {
    setMsg('');
    setErr('');
    try {
      await apiFetch(`/api/operadores/${op.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ activo: !op.activo }),
      });
      setMsg(`Operador "${op.username}" ${!op.activo ? 'activado' : 'desactivado'}.`);
      cargarOperadores();
    } catch (e) {
      setErr(e.message || 'No se pudo actualizar el estado');
    }
  }

  async function handleSavePassword(op) {
    if (!newPassword || newPassword.trim().length < 4) {
      setErr('La nueva clave debe tener al menos 4 caracteres.');
      return;
    }
    setMsg('');
    setErr('');
    try {
      await apiFetch(`/api/operadores/${op.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ password: newPassword.trim() }),
      });
      setMsg(`Clave actualizada para "${op.username}".`);
      setEditingPassId(null);
      setNewPassword('');
    } catch (e) {
      setErr(e.message || 'No se pudo cambiar la clave');
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-[#FF6B00]" />
          <div>
            <h2 className="font-display font-bold text-base text-[#0B1F3A]">
              Usuarios y Operadores
            </h2>
            <p className="text-xs text-[#475569]">
              Administrá accesos al panel por nombre de operador y clave (sin correo electrónico).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowNew((v) => !v);
            setMsg('');
            setErr('');
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-xs font-bold text-white"
        >
          <PlusCircle className="w-4 h-4" />
          {showNew ? 'Cerrar' : '+ Nuevo operador'}
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {err && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {showNew && (
        <form onSubmit={handleCreate} className="p-4 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-bold text-[#475569] mb-1">Nombre de operador</label>
            <input
              required
              type="text"
              placeholder="Ej: lucas_ventas"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#475569] mb-1">Clave</label>
            <input
              required
              type="password"
              minLength={4}
              placeholder="Mínimo 4 caracteres"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#475569] mb-1">Rol</label>
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm font-semibold"
            >
              <option value="ventas">Ventas</option>
              <option value="gerente">Gerente</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="py-2.5 px-4 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] disabled:bg-slate-300 text-white font-bold text-xs"
          >
            {saving ? 'Creando...' : 'Crear operador'}
          </button>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F7F8FA] text-[#475569] uppercase">
            <tr>
              <th className="px-3 py-2.5">Operador</th>
              <th className="px-3 py-2.5">Rol</th>
              <th className="px-3 py-2.5">Estado</th>
              <th className="px-3 py-2.5 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {operadores.map((op) => {
              const isSelf = op.username.toLowerCase() === currentUsername;
              return (
                <tr key={op.id} className="bg-white">
                  <td className="px-3 py-2.5 font-bold text-[#0B1F3A]">
                    {op.username}
                    {isSelf && (
                      <span className="ml-2 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#0B1F3A]/10 text-[#0B1F3A]">
                        Vos
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-bold ${
                        op.role === 'gerente'
                          ? 'bg-orange-50 text-[#FF6B00]'
                          : 'bg-blue-50 text-blue-700'
                      }`}
                    >
                      {op.role === 'gerente' ? 'Gerente' : 'Ventas'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-bold ${
                        op.activo
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {op.activo ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-2">
                      {editingPassId === op.id ? (
                        <>
                          <input
                            type="password"
                            placeholder="Nueva clave"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] text-xs w-32"
                          />
                          <button
                            type="button"
                            onClick={() => handleSavePassword(op)}
                            className="px-2.5 py-1 rounded-lg bg-[#0B1F3A] text-white font-bold"
                          >
                            Guardar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPassId(null);
                              setNewPassword('');
                            }}
                            className="px-2 py-1 rounded-lg border border-[#E2E8F0] text-[#475569]"
                          >
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPassId(op.id);
                            setNewPassword('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] hover:border-[#0B1F3A] text-[#0B1F3A] font-semibold"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Cambiar clave
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() => handleToggleActive(op)}
                        title={isSelf ? 'No podés desactivar tu propio usuario' : ''}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold disabled:opacity-40 disabled:cursor-not-allowed ${
                          op.activo
                            ? 'border border-red-200 text-red-700 hover:bg-red-50'
                            : 'border border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {op.activo ? 'Desactivar' : 'Activar'}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {operadores.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-4 text-center text-[#64748B]">
                  Cargando operadores...
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
