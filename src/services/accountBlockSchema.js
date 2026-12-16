let ensureBlockColumnsPromise;

async function addBlockedColumnIfMissing(db, tableName) {
  const [cols] = await db.query(
    `SHOW COLUMNS FROM ${tableName} LIKE 'is_blocked'`,
  );
  if (cols.length === 0) {
    await db.query(
      `ALTER TABLE ${tableName} ADD COLUMN is_blocked TINYINT(1) NOT NULL DEFAULT 0`,
    );
  }
}

function ensureAccountBlockColumns(db) {
  if (!ensureBlockColumnsPromise) {
    ensureBlockColumnsPromise = (async () => {
      await addBlockedColumnIfMissing(db, 'users');
      await addBlockedColumnIfMissing(db, 'faculty');
    })().catch((error) => {
      ensureBlockColumnsPromise = null;
      throw error;
    });
  }
  return ensureBlockColumnsPromise;
}

module.exports = { ensureAccountBlockColumns };
