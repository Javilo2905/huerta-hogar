'use client';

import { useEffect, useState } from 'react';
import { Clock, Power, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api';

function fmtDateAR(iso) {
  if (!iso) return 'Sin envíos todavía';
  try {
    return new Date(iso).toLocaleString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function WhatsappAutoScheduler({ groups = [], selectedGroups = [] }) {
  const [config, setConfig] = useState(null);
  const [nextRun, setNextRun] = useState(null);
  const [logs, setLogs] = useState([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function cargar() {
    try {
      const data = await apiFetch('/api/whatsapp/schedule');
      setConfig(data.config);
      setNextRun(data.nextRunEstimated);
      setLogs(data.logs || []);
    } catch (e) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    cargar();
  }, []);

  async function saveConfig(nextCfg) {
    setSaving(true);
    setMsg('');
    setErr('');
    try {
      const payload = {
        ...nextCfg,
        target_groups:
          nextCfg.target_groups && nextCfg.target_groups.length > 0
            ? nextCfg.target_groups
            : selectedGroups.length > 0
            ? selectedGroups
            : groups.map((g) => g.id),
      };
      const data = await apiFetch('/api/whatsapp/schedule', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setConfig(data.config);
      setNextRun(data.nextRunEstimated);
      setLogs(data.logs || []);
      setMsg(
        data.config.enabled
          ? 'Publicación automática ACTIVADA (Modo Nora Market).'
          : 'Configuración guardada (Modo automático PAUSADO).'
      );
    } catch (e) {
      setErr(e.message || 'No se pudo guardar la programación');
    } finally {
      setSaving(false);
    }
  }

  if (!config) return null;

  return (
    <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-[#FF6B00]" />
          <div>
            <h2 className="font-display font-bold text-base text-[#0B1F3A]">
              Publicación Automática (Modo Nora Market)
            </h2>
            <p className="text-xs text-[#475569]">
              Difunde ofertas, lanzamientos y tips con stock real dentro del horario configurado (hora Argentina).
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => saveConfig({ ...config, enabled: !config.enabled })}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
            config.enabled
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-slate-200 hover:bg-slate-300 text-[#0B1F3A]'
          }`}
        >
          <Power className="w-4 h-4" />
          {config.enabled ? 'Activo' : 'Pausado'}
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

      {/* Resumen en vivo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0]">
          <div className="text-[11px] font-bold uppercase text-[#64748B]">Último envío</div>
          <div className="text-sm font-bold text-[#0B1F3A] mt-0.5">{fmtDateAR(config.last_run_at)}</div>
        </div>
        <div className="p-3 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0]">
          <div className="text-[11px] font-bold uppercase text-[#64748B]">Próximo envío estimado</div>
          <div className="text-sm font-bold text-[#0B1F3A] mt-0.5">
            {config.enabled ? fmtDateAR(nextRun) : 'Pausado'}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0]">
          <div className="text-[11px] font-bold uppercase text-[#64748B]">Publicaciones de hoy</div>
          <div className="text-sm font-bold text-[#FF6B00] mt-0.5">
            {config.posts_sent_today} / {config.max_posts_per_day}
          </div>
        </div>
      </div>

      {/* Controles de programación */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-xs font-bold text-[#475569] mb-1">Frecuencia</label>
          <select
            value={config.interval_hours}
            onChange={(e) => setConfig({ ...config, interval_hours: Number(e.target.value) })}
            className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
          >
            <option value={2}>Cada 2 h</option>
            <option value={4}>Cada 4 h</option>
            <option value={6}>Cada 6 h</option>
            <option value={24}>1 vez por día</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#475569] mb-1">Inicio (AR)</label>
          <input
            type="time"
            value={config.window_start}
            onChange={(e) => setConfig({ ...config, window_start: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-[#475569] mb-1">Fin (AR)</label>
          <input
            type="time"
            value={config.window_end}
            onChange={(e) => setConfig({ ...config, window_end: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-[#475569] mb-1">Tope diario</label>
          <input
            type="number"
            min={1}
            max={20}
            value={config.max_posts_per_day}
            onChange={(e) => setConfig({ ...config, max_posts_per_day: Number(e.target.value) })}
            className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(config.include_status)}
            onChange={(e) => setConfig({ ...config, include_status: e.target.checked })}
          />
          Publicar también en Estados de WhatsApp (<code>status@broadcast</code>) cuando sea compatible
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={cargar}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#E2E8F0] text-xs font-bold text-[#475569]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualizar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => saveConfig(config)}
            className="px-4 py-2 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] disabled:bg-slate-300 text-white text-xs font-bold"
          >
            {saving ? 'Guardando...' : 'Guardar programación'}
          </button>
        </div>
      </div>

      {/* Historial reciente de publicaciones automáticas */}
      <div className="pt-2 border-t border-[#E2E8F0]">
        <div className="text-xs font-bold uppercase text-[#64748B] mb-2">
          Historial reciente de publicaciones automáticas
        </div>
        {logs.length === 0 ? (
          <div className="text-xs text-[#64748B] italic">
            Todavía no hay envíos automáticos registrados.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7F8FA] text-[#475569] uppercase">
                <tr>
                  <th className="px-3 py-2">Fecha</th>
                  <th className="px-3 py-2">Tipo</th>
                  <th className="px-3 py-2">Destino</th>
                  <th className="px-3 py-2">Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {logs.map((l) => (
                  <tr key={l.id} className="bg-white">
                    <td className="px-3 py-2 text-[#64748B]">{fmtDateAR(l.fecha)}</td>
                    <td className="px-3 py-2 font-bold uppercase text-[#0B1F3A]">{l.tipo}</td>
                    <td className="px-3 py-2 font-mono text-[#475569]">{l.destino}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold ${
                          l.resultado === 'ok'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {l.resultado}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
