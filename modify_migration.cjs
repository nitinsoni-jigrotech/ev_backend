const fs = require('fs');
let lines = fs.readFileSync('apps/Server/migrations/20250821103100-schema-fix.ts', 'utf8').split('\n');

let inUp = false;
let inDown = false;
let newLines = [];

for (let i = 0; i < lines.length; i++) {
  let line = lines[i];

  if (line.includes('up: async (queryInterface: QueryInterface) => {')) {
    inUp = true;
  }
  if (line.includes('down: async (queryInterface: QueryInterface) => {')) {
    inUp = false;
    inDown = true;
  }

  // Insert addConstraintSafely at the top of up
  if (inUp && line.includes('const addColumnSafely = async')) {
    newLines.push(`    const addConstraintSafely = async (tableName: string, constraintName: string, sql: string) => {`);
    newLines.push(`      if (!(await constraintExists(tableName, constraintName))) {`);
    newLines.push(`        await queryInterface.sequelize.query(sql);`);
    newLines.push(`      } else {`);
    newLines.push(`        console.log(\`Constraint \${constraintName} already exists on \${tableName}, skipping...\`);`);
    newLines.push(`      }`);
    newLines.push(`    };`);
    newLines.push(``);
  }

  // Insert renameColumnSafely at the top of up
  if (inUp && line.includes('const removeColumnSafely = async')) {
    newLines.push(`    const renameColumnSafely = async (tableName: string, oldName: string, newName: string) => {`);
    newLines.push(`      try {`);
    newLines.push(`        await queryInterface.renameColumn(tableName, oldName, newName);`);
    newLines.push(`      } catch (e: any) {`);
    newLines.push(`        console.log(\`Could not rename \${oldName} to \${newName} in \${tableName}:\`, e.message);`);
    newLines.push(`      }`);
    newLines.push(`    };`);
    newLines.push(``);
  }

  // Define helpers in down
  if (inDown && line.includes('const removeColumnSafely = async')) {
    // Add all 3 helpers for down
    newLines.push(`    const removeColumnSafely = async (tableName: string, columnName: string) => {`);
    newLines.push(`      try {`);
    newLines.push(`        await queryInterface.removeColumn(tableName, columnName);`);
    newLines.push(`      } catch (e: any) {`);
    newLines.push(`        console.log(\`Could not remove \${columnName} from \${tableName} (it might not exist):\`, e.message);`);
    newLines.push(`      }`);
    newLines.push(`    };`);
    newLines.push(`    const renameColumnSafely = async (tableName: string, oldName: string, newName: string) => {`);
    newLines.push(`      try {`);
    newLines.push(`        await queryInterface.renameColumn(tableName, oldName, newName);`);
    newLines.push(`      } catch (e: any) {`);
    newLines.push(`        console.log(\`Could not rename \${oldName} to \${newName} in \${tableName}:\`, e.message);`);
    newLines.push(`      }`);
    newLines.push(`    };`);
    newLines.push(`    const addColumnSafely = async (tableName: string, columnName: string, options: any) => {`);
    newLines.push(`      try {`);
    newLines.push(`        await queryInterface.addColumn(tableName, columnName, options);`);
    newLines.push(`      } catch (e: any) {`);
    newLines.push(`        if (e.message && e.message.includes('already exists')) {`);
    newLines.push(`          console.log(\`Column \${columnName} already exists in \${tableName}, skipping...\`);`);
    newLines.push(`        } else {`);
    newLines.push(`          throw e;`);
    newLines.push(`        }`);
    newLines.push(`      }`);
    newLines.push(`    };`);
    
    // Skip the existing removeColumnSafely block
    let brackets = 1;
    i++;
    while (brackets > 0 && i < lines.length) {
      if (lines[i].includes('{')) brackets++;
      if (lines[i].includes('}')) brackets--;
      i++;
    }
    i--;
    continue;
  }

  // Replace queryInterface calls outside helper definitions
  if (inUp) {
    if (line.includes("queryInterface.renameColumn('ChargingNeeds'")) {
      line = line.replace("queryInterface.renameColumn", "renameColumnSafely");
    }
    if (line.includes("queryInterface.renameColumn(tenantPartnersTable")) {
      line = line.replace("queryInterface.renameColumn", "renameColumnSafely");
    }

    // Replace ADD CONSTRAINT calls
    if (line.match(/await queryInterface\.sequelize\.query\(/)) {
      if (lines[i+1] && lines[i+1].includes('ADD CONSTRAINT')) {
        let sqlLine = lines[i+1];
        let match = sqlLine.match(/ALTER TABLE "([^"]+)" ADD CONSTRAINT "([^"]+)"/);
        if (match) {
          let tableName = match[1];
          let constraintName = match[2];
          let sql = sqlLine.trim().replace(/^'/, '').replace(/',?$/, '');
          newLines.push(`    await addConstraintSafely('${tableName}', '${constraintName}', '${sql}');`);
          i += 2; // skip the next line and the closing );
          continue;
        }
      }
    }
  }

  if (inDown) {
    if (line.includes('queryInterface.renameColumn')) {
      line = line.replace('queryInterface.renameColumn', 'renameColumnSafely');
    }
    if (line.includes('queryInterface.removeColumn')) {
      line = line.replace('queryInterface.removeColumn', 'removeColumnSafely');
    }
    if (line.includes('queryInterface.addColumn')) {
      line = line.replace('queryInterface.addColumn', 'addColumnSafely');
    }
  }

  newLines.push(line);
}

fs.writeFileSync('apps/Server/migrations/20250821103100-schema-fix.ts', newLines.join('\n'));
console.log('Refactored correctly!');
