-- ============================================================================
-- HUERTA HOGAR — Patch idempotente sobre schema.sql
-- Agrega columna is_demo en pedidos, caja_movimientos y comisiones para purga
-- limpia en PostgreSQL / Neon / Supabase sin romper instalaciones previas.
-- ============================================================================

ALTER TABLE IF EXISTS pedidos
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE IF EXISTS caja_movimientos
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE IF EXISTS comisiones
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

-- Marcar los 6 productos semilla originales como demo solo si coinciden los SKUs demo
UPDATE productos
SET is_demo = TRUE
WHERE sku IN ('HH-HEL-001', 'HH-LAV-002', 'HH-COC-003', 'HH-AIR-004', 'HH-MIC-005', 'HH-TV-006')
  AND is_demo = FALSE;
