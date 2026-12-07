const { Sequelize, QueryTypes } = require('sequelize');

async function main() {
  const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
    host: 'localhost',
    dialect: 'postgres',
    logging: false,
  });

  try {
    await sequelize.authenticate();
    console.log('Connected via Sequelize!');

    const table = 'InstalledCertificates';
    const oldName = 'InstalledCertificates_stationPkId_fkey';

    const rows = await sequelize.query(
      `SELECT COUNT(*) AS count FROM information_schema.table_constraints
         WHERE table_schema = 'public' AND table_name = :table AND constraint_name = :name`,
      { replacements: { table, name: oldName }, type: QueryTypes.SELECT },
    );

    console.log('Returned rows:', rows);
    console.log('Type of count:', typeof rows[0].count);
    console.log('Value of count:', rows[0].count);
    console.log('Is count > 0?', rows[0].count > 0);
    console.log('Is parseInt(count) > 0?', parseInt(rows[0].count, 10) > 0);

  } catch (err) {
    console.error(err);
  } finally {
    await sequelize.close();
  }
}

main();
