module.exports = function registerRequestRoutes(app, deps) {
  const { db, jwt, JWT_SECRET, getTokenFromRequest, cleanupOldActivity } = deps;

  function getNextCommissionOrder(callback) {
    const currentYear = new Date().getFullYear();
    db.all("SELECT details, created_at FROM requests WHERE LOWER(type) = 'comision'", [], (err, rows) => {
      if (err) return callback(err);
      let highest = 0;
      let currentYearRequests = 0;
      (rows || []).forEach(row => {
        const createdYear = row.created_at ? new Date(row.created_at).getFullYear() : null;
        let details = row.details;
        if (typeof details === 'string') {
          try { details = JSON.parse(details); } catch (e) { details = null; }
        }
        const orderMatch = details && String(details.order || '').match(/^(\d+)\/(\d{4})$/);
        if (createdYear === currentYear) currentYearRequests += 1;
        if (orderMatch && Number(orderMatch[2]) === currentYear) {
          highest = Math.max(highest, Number(orderMatch[1]));
        }
      });
      callback(null, `${String(Math.max(highest, currentYearRequests) + 1).padStart(3, '0')}/${currentYear}`);
    });
  }

  function insertRequestWithCommissionOrder(request, res) {
    const insert = (details) => {
      const sql = 'INSERT INTO requests (person_id, type, title, details, from_date, to_date, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime("now"))';
      const params = [request.person_id || null, String(request.type), request.title || null, details || null, request.from_date || null, request.to_date || null, request.userId || null];
      db.run(sql, params, function(err) {
        if (err) return res.status(500).json({ success: false, error: err.message });
        return res.json({ success: true, id: this.lastID });
      });
    };

    if (String(request.type).toLowerCase() !== 'comision') return insert(request.details);
    getNextCommissionOrder((err, order) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      let details = request.details;
      if (typeof details === 'string') {
        try { details = JSON.parse(details); } catch (e) { details = {}; }
      }
      details = details && typeof details === 'object' ? details : {};
      details.order = order;
      insert(JSON.stringify(details));
    });
  }

  app.get('/api/requests', (req, res) => {
    const type = req.query.type ? String(req.query.type).toLowerCase() : null;
    const limit = Math.min(5000, parseInt(req.query.limit, 10) || 10);
    const params = [];
    let sql = `SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id`;
    if (type) {
      sql += ' WHERE LOWER(r.type) = ?'; params.push(type);
    }
    sql += ' ORDER BY datetime(r.created_at) DESC LIMIT ?'; params.push(limit);
    db.all(sql, params, (err, rows) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      res.json(rows || []);
    });
  });

  app.get('/api/requests/next-commission-order', (req, res) => {
    getNextCommissionOrder((err, order) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      res.json({ success: true, order });
    });
  });

  app.post('/api/requests', (req, res) => {
    cleanupOldActivity();
    const token = getTokenFromRequest(req);
    if (!token) return res.status(401).json({ success: false, error: 'No token provided' });
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      const userId = decoded.id;
      const { person_id, type, title, details, from_date, to_date } = req.body;
      if (!type) return res.status(400).json({ success: false, error: 'Type is required' });
      if (String(type).toLowerCase() === 'comision' && from_date && to_date) {
        let detailObj = null;
        try { detailObj = (typeof details === 'string') ? JSON.parse(details) : details; } catch (e) { detailObj = null; }
        const cedulasToCheck = new Set();
        if (detailObj) {
          if (detailObj.leader && detailObj.leader.cedula) cedulasToCheck.add(String(detailObj.leader.cedula).replace(/\D+/g, ''));
          if (Array.isArray(detailObj.personnel)) {
            detailObj.personnel.forEach(p => { if (p && p.cedula) cedulasToCheck.add(String(p.cedula).replace(/\D+/g, '')); });
          }
        }
        if (cedulasToCheck.size > 0) {
          const overlapSql = "SELECT id, details, from_date, to_date FROM requests WHERE LOWER(type) = 'comision' AND NOT (date(to_date) < date(?) OR date(from_date) > date(?))";
          db.all(overlapSql, [from_date, to_date], (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            const conflicts = [];
            (rows || []).forEach(r => {
              try {
                const det = (typeof r.details === 'string') ? JSON.parse(r.details) : r.details || {};
                if (det) {
                  if (det.leader && det.leader.cedula && cedulasToCheck.has(String(det.leader.cedula).replace(/\D+/g, ''))) conflicts.push({ request_id: r.id, cedula: det.leader.cedula });
                  if (Array.isArray(det.personnel)) {
                    det.personnel.forEach(p => {
                      if (p && p.cedula && cedulasToCheck.has(String(p.cedula).replace(/\D+/g, ''))) conflicts.push({ request_id: r.id, cedula: p.cedula });
                    });
                  }
                }
              } catch (e) {}
            });
            if (conflicts.length > 0) {
              return res.status(400).json({ success: false, error: 'Conflicting commission assignment', conflicts });
            }
            insertRequestWithCommissionOrder({ person_id, type, title, details: detailObj || details, from_date, to_date, userId }, res);
          });
          return;
        }
      }
      insertRequestWithCommissionOrder({ person_id, type, title, details, from_date, to_date, userId }, res);
    } catch (e) {
      return res.status(401).json({ success: false, error: 'Invalid token' });
    }
  });

  app.post('/api/requests/repair-reposos', (req, res) => {
    db.all("SELECT id, details FROM requests WHERE LOWER(type) = 'reposo'", [], (err, rows) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      const updates = [];
      (rows || []).forEach(row => {
        try {
          let details = typeof row.details === 'string' ? JSON.parse(row.details || '{}') : (row.details || {});
          if (!details.tipo_reposo || String(details.tipo_reposo).trim() === '') {
            details.tipo_reposo = 'REPOSO MÉDICO';
            updates.push({ id: row.id, details: JSON.stringify(details) });
          }
        } catch (e) {}
      });

      if (updates.length === 0) return res.json({ success: true, updated: 0 });
      let completed = 0;
      let failed = false;
      updates.forEach(update => {
        db.run('UPDATE requests SET details = ? WHERE id = ?', [update.details, update.id], (updateErr) => {
          if (failed) return;
          if (updateErr) {
            failed = true;
            return res.status(500).json({ success: false, error: updateErr.message });
          }
          completed += 1;
          if (completed === updates.length) return res.json({ success: true, updated: completed });
        });
      });
    });
  });

  app.get('/api/requests/active_counts', (req, res) => {
    const now = new Date();
    const sql = "SELECT id, person_id, type, details, from_date, to_date FROM requests WHERE LOWER(type) IN ('comision','permiso','reposo')";
    db.all(sql, [], (err, rows) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      const commissions = new Set();
      const permisos = new Set();
      const reposos = new Set();

      (rows || []).forEach(row => {
        const from = row.from_date ? new Date(row.from_date) : null;
        const to = row.to_date ? new Date(row.to_date) : null;
        if (!from || !to || from > now || now > to) return;

        let details = row.details;
        try { if (typeof details === 'string') details = JSON.parse(details || '{}'); } catch (e) { details = {}; }
        const type = String(row.type || '').toLowerCase();
        const target = type === 'comision' ? commissions : type === 'permiso' ? permisos : reposos;
        const addPerson = person => {
          if (!person) return;
          if (person.cedula) target.add(String(person.cedula).replace(/\D+/g, ''));
          else if (person.id) target.add(`id:${String(person.id)}`);
        };
        if (Array.isArray(details && details.personnel)) details.personnel.forEach(addPerson);
        addPerson(details && details.leader);
        if (row.person_id) target.add(`personid:${String(row.person_id)}`);
      });

      const permisosUnion = new Set([...permisos, ...reposos]);
      return res.json({
        success: true,
        commissions: commissions.size,
        permisos: permisos.size,
        reposos: reposos.size,
        permisos_union: permisosUnion.size,
      });
    });
  });

  app.get('/api/requests/:id', (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid id' });
    db.get("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE r.id = ?", [id], (err, row) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      if (!row) return res.status(404).json({ success: false, error: 'Not found' });
      res.json(row);
    });
  });

  app.put('/api/requests/:id', (req, res) => {
    cleanupOldActivity();
    const token = getTokenFromRequest(req);
    if (!token) return res.status(401).json({ success: false, error: 'No token provided' });
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      const userId = decoded.id;
      const id = parseInt(req.params.id, 10);
      if (!id) return res.status(400).json({ success: false, error: 'Invalid id' });
      const { person_id, type, title, details, from_date, to_date } = req.body;
      if (String(type).toLowerCase() === 'comision' && from_date && to_date) {
        let detailObj = null;
        try { detailObj = (typeof details === 'string') ? JSON.parse(details) : details; } catch (e) { detailObj = null; }
        const cedulasToCheck = new Set();
        if (detailObj) {
          if (detailObj.leader && detailObj.leader.cedula) cedulasToCheck.add(String(detailObj.leader.cedula).replace(/\D+/g, ''));
          if (Array.isArray(detailObj.personnel)) {
            detailObj.personnel.forEach(p => { if (p && p.cedula) cedulasToCheck.add(String(p.cedula).replace(/\D+/g, '')); });
          }
        }
        if (cedulasToCheck.size > 0) {
          const overlapSql = "SELECT id, details, from_date, to_date FROM requests WHERE LOWER(type) = 'comision' AND id != ? AND NOT (date(to_date) < date(?) OR date(from_date) > date(?))";
          db.all(overlapSql, [id, from_date, to_date], (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            const conflicts = [];
            (rows || []).forEach(r => {
              try {
                const det = (typeof r.details === 'string') ? JSON.parse(r.details) : r.details || {};
                if (det) {
                  if (det.leader && det.leader.cedula && cedulasToCheck.has(String(det.leader.cedula).replace(/\D+/g, ''))) conflicts.push({ request_id: r.id, cedula: det.leader.cedula });
                  if (Array.isArray(det.personnel)) {
                    det.personnel.forEach(p => {
                      if (p && p.cedula && cedulasToCheck.has(String(p.cedula).replace(/\D+/g, ''))) conflicts.push({ request_id: r.id, cedula: p.cedula });
                    });
                  }
                }
              } catch (e) {}
            });
            if (conflicts.length > 0) {
              return res.status(400).json({ success: false, error: 'Conflicting commission assignment', conflicts });
            }
            const updSql = 'UPDATE requests SET person_id = ?, type = ?, title = ?, details = ?, from_date = ?, to_date = ?, updated_by = ?, updated_at = datetime("now") WHERE id = ?';
            const params = [person_id || null, String(type), title || null, details || null, from_date || null, to_date || null, userId || null, id];
            db.run(updSql, params, function(err2) {
              if (err2) return res.status(500).json({ success: false, error: err2.message });
              return res.json({ success: true, id });
            });
          });
          return;
        }
      }
      const sql = 'UPDATE requests SET person_id = ?, type = ?, title = ?, details = ?, from_date = ?, to_date = ?, updated_by = ?, updated_at = datetime("now") WHERE id = ?';
      const params = [person_id || null, String(type), title || null, details || null, from_date || null, to_date || null, userId || null, id];
      db.run(sql, params, function(err) {
        if (err) return res.status(500).json({ success: false, error: err.message });
        return res.json({ success: true, id });
      });
    } catch (e) {
      return res.status(401).json({ success: false, error: 'Invalid token' });
    }
  });
};
