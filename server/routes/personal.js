module.exports = function registerPersonalRoutes(app, deps) {
  const { db, hasColumn, hasStatusColumn } = deps;

  app.get('/api/personal', (req, res) => {
    if (hasColumn['personal_categoria_id']) {
      db.all('SELECT p.*, c.slug as categoria_slug, c.name as categoria_name FROM personal p LEFT JOIN categories c ON p.categoria_id = c.id ORDER BY p.id ASC', [], (err, rows) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        res.json(rows);
      });
    } else {
      db.all('SELECT * FROM personal ORDER BY id ASC', [], (err, rows) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        res.json(rows);
      });
    }
  });

  app.get('/api/personal/stats', (req, res) => {
    const totalSql = hasStatusColumn['personal'] ? "SELECT COUNT(*) as total FROM personal WHERE status = 'active'" : 'SELECT COUNT(*) as total FROM personal';
    db.get(totalSql, (err, totalRes) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      if (hasColumn['personal_categoria_id']) {
        db.get("SELECT COUNT(*) as oficiales FROM personal p JOIN categories c ON p.categoria_id = c.id WHERE LOWER(c.slug) LIKE '%oficial%' OR LOWER(c.name) LIKE '%oficial%'", (err, oficialesRes) => {
          if (err) return res.status(500).json({ success: false, error: err.message });
          db.get("SELECT COUNT(*) as tropaProfesional FROM personal p JOIN categories c ON p.categoria_id = c.id WHERE LOWER(c.slug) LIKE '%tropa%' OR LOWER(c.name) LIKE '%profesional%'", (err, tpRes) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            db.get("SELECT COUNT(*) as personalCivil FROM personal p JOIN categories c ON p.categoria_id = c.id WHERE LOWER(c.slug) LIKE '%civil%' OR LOWER(c.name) LIKE '%civil%'", (err, pcRes) => {
              if (err) return res.status(500).json({ success: false, error: err.message });
              res.json({ total: totalRes.total || 0, oficiales: oficialesRes.oficiales || 0, tropaProfesional: tpRes.tropaProfesional || 0, personalCivil: pcRes.personalCivil || 0 });
            });
          });
        });
      } else {
        db.get("SELECT COUNT(*) as oficiales FROM personal WHERE UPPER(categoria) LIKE '%OFICIAL%'", (err, oficialesRes) => {
          if (err) return res.status(500).json({ success: false, error: err.message });
          db.get("SELECT COUNT(*) as tropaProfesional FROM personal WHERE UPPER(categoria) LIKE '%PROFESIONAL%'", (err, tpRes) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            db.get("SELECT COUNT(*) as personalCivil FROM personal WHERE UPPER(categoria) LIKE '%CIVIL%'", (err, pcRes) => {
              if (err) return res.status(500).json({ success: false, error: err.message });
              res.json({ total: totalRes.total || 0, oficiales: oficialesRes.oficiales || 0, tropaProfesional: tpRes.tropaProfesional || 0, personalCivil: pcRes.personalCivil || 0 });
            });
          });
        });
      }
    });
  });

  app.get('/api/personal/:id', (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid person id' });
    if (hasColumn['personal_categoria_id']) {
      db.get('SELECT p.*, c.slug as categoria_slug, c.name as categoria_name FROM personal p LEFT JOIN categories c ON p.categoria_id = c.id WHERE p.id = ?', [id], (err, row) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        if (!row) return res.status(404).json({ success: false, error: 'Not found' });
        res.json({ success: true, row });
      });
    } else {
      db.get('SELECT * FROM personal WHERE id = ?', [id], (err, row) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        if (!row) return res.status(404).json({ success: false, error: 'Not found' });
        res.json({ success: true, row });
      });
    }
  });

  app.get('/api/personal/category/:category', (req, res) => {
    const slug = req.params.category;
    db.get('SELECT id, name, slug FROM categories WHERE slug = ?', [slug], (err, cat) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      if (!cat) {
        const normalized = slug.toUpperCase();
        const normalizedSpaces = normalized.replace(/[-_]/g, ' ');
        return db.all(
          "SELECT * FROM personal WHERE UPPER(categoria) LIKE ? OR UPPER(REPLACE(categoria, '-', ' ')) LIKE ? OR UPPER(REPLACE(categoria, '_', ' ')) LIKE ? ORDER BY id ASC",
          [`%${normalizedSpaces}%`, `%${normalizedSpaces}%`, `%${normalizedSpaces}%`],
          (err2, rows) => {
            if (err2) return res.status(500).json({ success: false, error: err2.message });
            return res.json(rows);
          }
        );
      }
      db.all('SELECT p.*, c.slug as categoria_slug, c.name as categoria_name FROM personal p LEFT JOIN categories c ON p.categoria_id = c.id WHERE p.categoria_id = ? ORDER BY p.id ASC', [cat.id], (err2, rows) => {
        if (err2) return res.status(500).json({ success: false, error: err2.message });
        res.json(rows);
      });
    });
  });
};
