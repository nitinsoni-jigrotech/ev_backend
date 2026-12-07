import { QueryInterface, DataTypes } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => {
  try {
    await q.addColumn(t, c, o, ...args);
  } catch (e: any) {
    const msg = e.message || "";
    if (msg.includes("already exists") || msg.includes("duplicate column") || msg.includes("does not exist") || msg.includes("relation")) {
      console.log(`Skipping .: `);
      return;
    }
    throw e;
  }
};
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: any, Sequelize: any) => {
    await _safeAdd(queryInterface, 'WebsiteContactInfo', 'termsConditions', {
      type: Sequelize.JSON,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'WebsiteContactInfo', 'privacyPolicy', {
      type: Sequelize.JSON,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'WebsiteContactInfo', 'refundPolicy', {
      type: Sequelize.JSON,
      allowNull: true,
    });
  },

  down: async (queryInterface: any, Sequelize: any) => {
    await _safeRemove(queryInterface, 'WebsiteContactInfo', 'termsConditions');
    await _safeRemove(queryInterface, 'WebsiteContactInfo', 'privacyPolicy');
    await _safeRemove(queryInterface, 'WebsiteContactInfo', 'refundPolicy');
  },
};
