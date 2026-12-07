const { Client } = require('pg');
const fs = require('fs');

async function generateSeed() {
  const client = new Client('postgresql://citrine:citrine@localhost:5433/citrine');
  await client.connect();

  const res = await client.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'`);
  const tables = res.rows.map(r => r.table_name);
  
  const fkRes = await client.query(`
    SELECT
        tc.table_name,
        ccu.table_name AS foreign_table_name
    FROM
        information_schema.table_constraints AS tc
        JOIN information_schema.key_column_usage AS kcu
          ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage AS ccu
          ON ccu.constraint_name = tc.constraint_name
          AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
  `);
  const deps = {};
  for (const t of tables) deps[t] = [];
  for (const row of fkRes.rows) {
    if (deps[row.table_name] && row.table_name !== row.foreign_table_name) {
      deps[row.table_name].push(row.foreign_table_name);
    }
  }
  
  const ordered = [];
  const visited = new Set();
  
  function visit(t, path) {
    if (visited.has(t)) return;
    if (path.has(t)) return; // cycle
    path.add(t);
    for (const d of (deps[t] || [])) visit(d, path);
    path.delete(t);
    visited.add(t);
    ordered.push(t);
  }
  
  for (const t of tables) visit(t, new Set());

  let seedFileContent = `const { Client } = require('pg');\n\nasync function seed() {\n  const client = new Client('postgresql://citrine:citrine@localhost:5432/citrine');\n  await client.connect();\n  try {\n`;

  const allTablesQuoted = ordered.map(t => `"${t}"`).join(', ');
  seedFileContent += `    console.log('Truncating tables...');\n`;
  seedFileContent += `    await client.query('TRUNCATE TABLE ${allTablesQuoted} CASCADE;');\n`;
  seedFileContent += `    await client.query("SET session_replication_role = 'replica';");\n`;

  for (const table of ordered) {
    const dataRes = await client.query(`SELECT * FROM "${table}"`);
    if (dataRes.rows.length === 0) continue;
    
    const colRes = await client.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=$1`, [table]);
    const colTypes = {};
    for (const row of colRes.rows) colTypes[row.column_name] = row.data_type;

    seedFileContent += `\n    // Seed for ${table}\n`;
    for (const row of dataRes.rows) {
      const keys = Object.keys(row).map(k => `"${k}"`);
      const placeholders = Object.keys(row).map((_, i) => `$${i + 1}`);
      const values = Object.keys(row).map(k => {
        let v = row[k];
        if (v === null) return null;
        if (colTypes[k] === 'json' || colTypes[k] === 'jsonb') {
          return JSON.stringify(v); // stringify JSON so pg driver sends it as text
        }
        return v;
      });
      const valuesStr = JSON.stringify(values);
      
      seedFileContent += `    await client.query(\`INSERT INTO "${table}" (${keys.join(', ')}) VALUES (${placeholders.join(', ')}) ON CONFLICT DO NOTHING;\`, ${valuesStr});\n`;
    }
  }

  seedFileContent += `\n    await client.query("SET session_replication_role = 'origin';");\n    console.log('Seed completed successfully.');\n  } catch (err) {\n    console.error('Error seeding:', err);\n  } finally {\n    await client.end();\n  }\n}\n\nseed();\n`;

  fs.writeFileSync('db_seed.cjs', seedFileContent);
  console.log('Seed file db_seed.cjs generated with correct table order.');
  await client.end();
}

generateSeed();
