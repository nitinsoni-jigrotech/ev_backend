// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
'use strict';

/** @type {import('sequelize-cli').Migration} */
import { QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };
const _safeAddConstraint = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.addConstraint(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveConstraint = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeConstraint(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeAddIndex = async (q: any, t: string, f: any, ...args: any[]) => { try { await q.addIndex(t, f, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveIndex = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeIndex(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };


export default {
  up: async (queryInterface: QueryInterface) => {
    // Drop the existing index that does not include tenantId, which prevents
    // different tenants from using the same idToken+idTokenType combination.
    console.log('Dropping index idToken_type (missing tenantId)...');
    try {
      await _safeRemoveIndex(queryInterface, 'Authorizations', 'idToken_type');
      console.log('Successfully dropped index: idToken_type');
    } catch (error: any) {
      if (error.message?.includes('does not exist')) {
        console.log('Index idToken_type does not exist, skipping removal');
      } else {
        throw error;
      }
    }

    console.log('Checking for duplicate tenantId/idToken/idTokenType combinations...');

    const [duplicates] = await queryInterface.sequelize.query(`
      SELECT "tenantId", "idToken", "idTokenType", COUNT(*) as count
      FROM "Authorizations"
      WHERE "idToken" IS NOT NULL
      GROUP BY "tenantId", "idToken", "idTokenType"
      HAVING COUNT(*) > 1
      ORDER BY "tenantId", "idToken", "idTokenType"
    `);

    if (duplicates.length > 0) {
      console.error('Cannot create unique index due to duplicate data:');
      duplicates.forEach((dup: any) => {
        console.error(
          `  - tenantId: "${dup.tenantId}", idToken: "${dup.idToken}", idTokenType: "${dup.idTokenType}", count: ${dup.count}`,
        );
      });
      throw new Error(
        `Migration failed: Found ${duplicates.length} duplicate tenantId/idToken/idTokenType combinations. ` +
          'Please resolve these duplicates before running this migration. ' +
          'You may need to update or remove duplicate records in the Authorizations table.',
      );
    }

    console.log('No duplicates found. Proceeding with index creation...');

    await _safeAddIndex(queryInterface, 'Authorizations', ['tenantId', 'idToken', 'idTokenType'], {
      unique: true,
      name: 'idToken_type',
    });
    console.log('Successfully created unique index: idToken_type');
  },

  down: async (queryInterface: QueryInterface) => {
    console.log('Reverting to index without tenantId...');

    try {
      await _safeRemoveIndex(queryInterface, 'Authorizations', 'idToken_type');
      console.log('Successfully dropped index: idToken_type');
    } catch (error: any) {
      if (error.message?.includes('does not exist')) {
        console.log('Index idToken_type does not exist, skipping removal');
      } else {
        throw error;
      }
    }

    await _safeAddIndex(queryInterface, 'Authorizations', ['idToken', 'idTokenType'], {
      unique: true,
      name: 'idToken_type',
    });
    console.log('Successfully recreated original index: idToken_type');
  },
};
