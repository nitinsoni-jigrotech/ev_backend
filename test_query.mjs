import { Sequelize } from 'sequelize';
import { ActivityLog } from './packages/core/dist/src/dal/layers/sequelize/model/ActivityLog.js';

const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
});
sequelize.addModels([ActivityLog]);
async function test() {
  try {
    const logs = await ActivityLog.findAll();
    console.log("Success", logs.length);
  } catch (err) {
    console.error(err);
  }
}
test();
