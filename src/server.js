// Starts the API. The tables are created first, so a fresh database works
// without any manual step.
const app = require('./app');
const db = require('./db');

const PORT = process.env.PORT || 3000;

db.migrate()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`ALZOZ orders API is running on http://localhost:${PORT} (${db.isPostgres ? 'postgres' : 'sqlite'})`);
    });
  })
  .catch((err) => {
    console.error('the database is not ready:', err.message);
    process.exit(1);
  });
