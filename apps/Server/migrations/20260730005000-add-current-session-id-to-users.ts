import { QueryInterface, DataTypes } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    try {
      const userCols = await queryInterface.describeTable('Users');
      if (!userCols.currentSessionId) {
        console.log('Adding "currentSessionId" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'currentSessionId', {
          type: DataTypes.STRING,
          allowNull: true,
        });
      } else {
        console.log('"currentSessionId" already exists.');
      }
    } catch (e: any) {
      console.warn('Could not add currentSessionId:', e.message);
    }
  },

  down: async (queryInterface: QueryInterface) => {
    try {
      await _safeRemove(queryInterface, 'Users', 'currentSessionId');
    } catch (e: any) {
      console.warn('Could not remove currentSessionId:', e.message);
    }
  },
};
