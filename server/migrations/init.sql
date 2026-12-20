-- Migration: Create schema for Smart Access personal
-- Run this SQL in SQLite DB Browser or via sqlite3 CLI

PRAGMA foreign_keys = ON;

-- Users (administrators/accounts)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  creado DATETIME DEFAULT (datetime('now','localtime')),
  actualizado DATETIME DEFAULT (datetime('now','localtime'))
);

-- Categories: MENU top-level, G-1..G-4 and others
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,      -- used in URLs (e.g. "personal-g-1")
  name TEXT NOT NULL,             -- human readable name (e.g. "Personal (G-1)")
  group_code TEXT NULL,
  parent_id INTEGER NULL,
  sort_order INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT (datetime('now','localtime')),
  FOREIGN KEY (parent_id) REFERENCES categories(id) ON DELETE SET NULL
);

-- Ranks or grades (optional lookup table) — can be used by app to normalize 'grado'
CREATE TABLE IF NOT EXISTS grades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

-- personal table
CREATE TABLE IF NOT EXISTS personal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grado TEXT,              -- optionally normalized to grades.id if you want
  nombres TEXT NOT NULL,
  apellidos TEXT NOT NULL,
  cedula TEXT UNIQUE NOT NULL,
  direccion TEXT,
  categoria_id INTEGER,     -- foreign key to categories
  status TEXT DEFAULT 'active',
  condicion TEXT,           -- reason for inactivity
  ubicacion TEXT,           -- location (Venezuelan state)
  face_descriptor TEXT,     -- JSON array of face descriptor floats for recognition
  created_by INTEGER,
  creado DATETIME DEFAULT (datetime('now','localtime')),
  actualizado DATETIME DEFAULT (datetime('now','localtime')),
  FOREIGN KEY (categoria_id) REFERENCES categories(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

-- Useful indexes
CREATE INDEX IF NOT EXISTS idx_personal_cedula ON personal(cedula);
CREATE INDEX IF NOT EXISTS idx_personal_categoria_id ON personal(categoria_id);
CREATE INDEX IF NOT EXISTS idx_categories_slug ON categories(slug);

-- Deleted personnel archive; entries expire one year after deletion.
CREATE TABLE IF NOT EXISTS deleted_personal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  original_id INTEGER,
  person_data TEXT NOT NULL,
  deleted_at DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
  expires_at DATETIME NOT NULL,
  deleted_by INTEGER,
  FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL
);

-- Password reset tokens table
CREATE TABLE IF NOT EXISTS reset_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used INTEGER DEFAULT 0,
  creado DATETIME DEFAULT (datetime('now','localtime')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_reset_tokens_user_id ON reset_tokens(user_id);

-- Seed categories (MENU, PERSONAL G-1, INTELIGENCIA G-2, OPERACIONES G-3, LOGISTICA G-4)
-- Seed categories (MENU, PERSONAL G-1, INTELIGENCIA G-2, OPERACIONES G-3, LOGISTICA G-4)
INSERT INTO categories (slug, name, group_code, parent_id, sort_order)
VALUES
  ('menu', 'MENU', NULL, NULL, 1),
  ('plana-mayor', 'PLANA MAYOR', NULL, NULL, 10),
  ('personal-g-1', 'PERSONAL (G-1)', 'G-1', NULL, 20),
  ('oficiales-almirantes', 'OFICIALES ALMIRANTES', 'G-1', (SELECT id FROM categories WHERE slug='personal-g-1'), 21),
  ('oficiales-superiores', 'OFICIALES SUPERIORES', 'G-1', (SELECT id FROM categories WHERE slug='personal-g-1'), 22),
  ('oficiales-subalternos', 'OFICIALES SUBALTERNOS', 'G-1', (SELECT id FROM categories WHERE slug='personal-g-1'), 23),
  ('tropa-profesional', 'TROPA PROFESIONAL', 'G-1', (SELECT id FROM categories WHERE slug='personal-g-1'), 24),
  ('tropa-alistada', 'TROPA ALISTADA', 'G-1', (SELECT id FROM categories WHERE slug='personal-g-1'), 25)
;

-- Optional seed grades
INSERT OR IGNORE INTO grades (slug, name) VALUES
  ('capitan-navio', 'Capitán de Navío'),
  ('capitan-fragata', 'Capitán de Fragata'),
  ('capitan-corbeta', 'Capitán de Corbeta'),
  ('teniente-navio', 'Teniente de Navío');

-- Sample admin user (password hashing not added here; store hashed password in production)
INSERT OR IGNORE INTO users (name, email, password_hash, role)
VALUES ('CA. Gago Martinez','admin@example.com','admin-hash-placeholder','admin');

-- Example sample personal data
INSERT INTO personal (grado, nombres, apellidos, cedula, direccion, categoria_id)
VALUES
  ('Capitán de Navío', 'Juan', 'Pérez', '10000001', 'Av. Principal 123', (SELECT id FROM categories WHERE slug='plana-mayor')),
  ('Teniente de Navío', 'María', 'González', '10000002', 'Calle Secundaria 45', (SELECT id FROM categories WHERE slug='tropa-profesional')),
  ('Cabo', 'Luis', 'Rodríguez', '10000003', 'Barrio Central 12', (SELECT id FROM categories WHERE slug='tropa-alistada'));

-- Sample inactive personal
INSERT INTO personal (grado, nombres, apellidos, cedula, direccion, categoria_id, status, condicion, ubicacion)
VALUES
  ('Capitán de Fragata', 'Carlos', 'Martinez', '10000004', 'Centro Historico', (SELECT id FROM categories WHERE slug='oficiales-superiores'), 'inactive', 'Permiso Vacacional', 'Caracas'),
  ('Teniente de Corbeta', 'Ana', 'Lopez', '10000005', 'Zona Industrial', (SELECT id FROM categories WHERE slug='oficiales-subalternos'), 'inactive', 'Reposo Médico', 'Miranda'),
  ('Sargento', 'Pedro', 'Garcia', '10000006', 'Sector Este', (SELECT id FROM categories WHERE slug='tropa-profesional'), 'inactive', 'Permiso Especial', 'Zulia'),
  ('Soldado', 'Rosa', 'Hernandez', '10000007', 'Barrio Nuevo', (SELECT id FROM categories WHERE slug='tropa-alistada'), 'inactive', 'Comisión', 'Táchira');

  -- Backfill: create categories for any textual 'categoria' values and map them to categoria_id
  INSERT OR IGNORE INTO categories (slug, name)
  SELECT LOWER(REPLACE(TRIM(categoria), ' ', '-')) as slug, TRIM(categoria) as name
  FROM personal WHERE categoria IS NOT NULL AND TRIM(categoria) <> '';

  UPDATE personal
  SET categoria_id = (SELECT id FROM categories WHERE name = personal.categoria)
  WHERE categoria_id IS NULL AND TRIM(categoria) <> '';

-- End of migration

