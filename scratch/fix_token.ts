import { Sequelize } from 'sequelize-typescript';
import { Authorization } from '../packages/core/src/dal/layers/sequelize/model/Authorization/Authorization.js';
import * as dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: path.resolve(__dirname, '../citrineos.sqlite'),
  logging: false,
});

sequelize.addModels([Authorization]);

async function run() {
  try {
    await sequelize.authenticate();
    console.log('Connection has been established successfully.');
    
    // Update the AABBCCDD token
    const result = await Authorization.update(
      { concurrentTransaction: true },
      { where: { idToken: 'AABBCCDD' } }
    );
    console.log('Update result:', result);
    
    console.log('Successfully updated AABBCCDD token to allow concurrent transactions.');
  } catch (error) {
    console.error('Unable to connect to the database:', error);
  } finally {
    await sequelize.close();
  }
}

run();
