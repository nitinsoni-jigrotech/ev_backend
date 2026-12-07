import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Adding missing columns to Chargers...');
    const columns = await queryInterface.describeTable('Chargers');

    if (!columns['connectorType']) await _safeAdd(queryInterface, 'Chargers', 'connectorType', { type: DataTypes.STRING, allowNull: true });
    if (!columns['name']) await _safeAdd(queryInterface, 'Chargers', 'name', { type: DataTypes.STRING, allowNull: true });
    if (!columns['pricePerUnit']) await _safeAdd(queryInterface, 'Chargers', 'pricePerUnit', { type: DataTypes.FLOAT, allowNull: true });
    if (!columns['totalSlots']) await _safeAdd(queryInterface, 'Chargers', 'totalSlots', { type: DataTypes.INTEGER, defaultValue: 0 });
    if (!columns['availableSlots']) await _safeAdd(queryInterface, 'Chargers', 'availableSlots', { type: DataTypes.INTEGER, defaultValue: 0 });
    if (!columns['powerLabel']) await _safeAdd(queryInterface, 'Chargers', 'powerLabel', { type: DataTypes.STRING, allowNull: true });
  },

  down: async (queryInterface: QueryInterface) => {}
};
