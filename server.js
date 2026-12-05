const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'frontend')));

app.get('/api/cloud-health', (req, res) => {
  res.json({
    ok: true,
    service: 'OMNI-CORE Cloud & Simulation Hub',
    timestamp: new Date().toISOString()
  });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'frontend', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`OMNI-CORE corriendo en http://localhost:${PORT}`);
});
