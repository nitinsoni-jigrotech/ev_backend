import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Adding more missing columns to Stations...');
    const columns = await queryInterface.describeTable('Stations');

    if (!columns['pricePerUnit']) await _safeAdd(queryInterface, 'Stations', 'pricePerUnit', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['currency']) await _safeAdd(queryInterface, 'Stations', 'currency', { type: DataTypes.STRING, defaultValue: 'INR' });
    if (!columns['connectorTypes']) await _safeAdd(queryInterface, 'Stations', 'connectorTypes', { type: DataTypes.STRING, allowNull: true });
    if (!columns['maxPower']) await _safeAdd(queryInterface, 'Stations', 'maxPower', { type: DataTypes.FLOAT, defaultValue: 0 });
    if (!columns['image']) await _safeAdd(queryInterface, 'Stations', 'image', { type: DataTypes.TEXT, allowNull: true });
    if (!columns['isFastCharging']) await _safeAdd(queryInterface, 'Stations', 'isFastCharging', { type: DataTypes.BOOLEAN, defaultValue: false });
    if (!columns['priceDC']) await _safeAdd(queryInterface, 'Stations', 'priceDC', { type: DataTypes.FLOAT, defaultValue: 18 });
    if (!columns['priceAC']) await _safeAdd(queryInterface, 'Stations', 'priceAC', { type: DataTypes.FLOAT, defaultValue: 12 });
    if (!columns['parkingFeePerHour']) await _safeAdd(queryInterface, 'Stations', 'parkingFeePerHour', { type: DataTypes.FLOAT, defaultValue: 20 });
    if (!columns['sessionFee']) await _safeAdd(queryInterface, 'Stations', 'sessionFee', { type: DataTypes.FLOAT, defaultValue: 20 });
    if (!columns['convenienceFee']) await _safeAdd(queryInterface, 'Stations', 'convenienceFee', { type: DataTypes.FLOAT, defaultValue: 15 });
    if (!columns['gstPercent']) await _safeAdd(queryInterface, 'Stations', 'gstPercent', { type: DataTypes.INTEGER, defaultValue: 18 });
    if (!columns['totalSlots']) await _safeAdd(queryInterface, 'Stations', 'totalSlots', { type: DataTypes.INTEGER, defaultValue: 20 });
    if (!columns['availableSlots']) await _safeAdd(queryInterface, 'Stations', 'availableSlots', { type: DataTypes.INTEGER, defaultValue: 0 });
  },

  down: async (queryInterface: QueryInterface) => {}
};
