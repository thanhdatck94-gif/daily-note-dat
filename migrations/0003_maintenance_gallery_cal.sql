-- Bảng Nhật ký & Ghi chú Quản lý Team Bảo trì
CREATE TABLE IF NOT EXISTS maintenance_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_name TEXT NOT NULL,
  area TEXT DEFAULT '',
  log_type TEXT NOT NULL DEFAULT 'incident' CHECK (log_type IN ('incident', 'pm', 'inspection', 'handover', 'spare_part')),
  severity TEXT NOT NULL DEFAULT 'normal' CHECK (severity IN ('critical', 'high', 'normal')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_parts', 'resolved')),
  assignee TEXT DEFAULT '',
  log_date TEXT NOT NULL,
  notes TEXT DEFAULT '',
  resolution TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Bảng Kho lưu trữ ảnh chụp / cắt màn hình (đã nén nhẹ) kèm ghi chú
CREATE TABLE IF NOT EXISTS media_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  tag TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  image_data TEXT NOT NULL,
  original_size INTEGER NOT NULL DEFAULT 0,
  compressed_size INTEGER NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_maint_status ON maintenance_logs(status, severity, log_date);
CREATE INDEX IF NOT EXISTS idx_media_created ON media_notes(created_at);
