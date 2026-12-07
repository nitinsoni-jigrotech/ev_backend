import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Adding missing columns to Stations...');
    const columns = await queryInterface.describeTable('Stations');

    if (!columns['pincode']) await _safeAdd(queryInterface, 'Stations', 'pincode', { type: DataTypes.STRING, allowNull: true });
    if (!columns['contactNumber']) await _safeAdd(queryInterface, 'Stations', 'contactNumber', { type: DataTypes.STRING, allowNull: true });
    if (!columns['sector']) await _safeAdd(queryInterface, 'Stations', 'sector', { type: DataTypes.STRING, allowNull: true });
    if (!columns['isOpen']) await _safeAdd(queryInterface, 'Stations', 'isOpen', { type: DataTypes.BOOLEAN, defaultValue: true });
    if (!columns['openTime']) await _safeAdd(queryInterface, 'Stations', 'openTime', { type: DataTypes.STRING, allowNull: true });
    if (!columns['closeTime']) await _safeAdd(queryInterface, 'Stations', 'closeTime', { type: DataTypes.STRING, allowNull: true });
    if (!columns['reviewCount']) await _safeAdd(queryInterface, 'Stations', 'reviewCount', { type: DataTypes.INTEGER, defaultValue: 0 });
    if (!columns['rating']) await _safeAdd(queryInterface, 'Stations', 'rating', { type: DataTypes.FLOAT, defaultValue: 0 });
  },

  down: async (queryInterface: QueryInterface) => {}
};
