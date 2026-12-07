import { QueryInterface, DataTypes } from 'sequelize';

export default {
  up: async (queryInterface: QueryInterface) => {
    // ── Change columns in SupportTickets to TEXT ──
    const textColumns = ['attachment', 'description', 'subject'];

    for (const colName of textColumns) {
      try {
        await queryInterface.changeColumn('SupportTickets', colName, {
          type: DataTypes.TEXT,
          allowNull: true,
        });
        console.log(`Changed column ${colName} to TEXT in SupportTickets table.`);
      } catch (error: any) {
        // If changeColumn fails (e.g. column doesn't exist yet), attempt addColumn
        try {
          await queryInterface.addColumn('SupportTickets', colName, {
            type: DataTypes.TEXT,
            allowNull: true,
          });
          console.log(`Added column ${colName} as TEXT to SupportTickets table.`);
        } catch (addError: any) {
          console.warn(`Could not update/add ${colName} in SupportTickets:`, error.message || addError.message);
        }
      }
    }
  },

  down: async (queryInterface: QueryInterface) => {
    try {
      await queryInterface.changeColumn('SupportTickets', 'attachment', {
        type: DataTypes.STRING(255),
        allowNull: true,
      });
    } catch (e: any) {
      console.warn('Could not revert SupportTickets columns:', e.message);
    }
  }
};
