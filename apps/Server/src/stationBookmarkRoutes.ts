// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Favourite, Station } from '@citrineos/core';
import * as crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'citrineos-default-secret-key-change-me-in-production';

/**
 * Extracts userId from the request's Authorization header.
 * Falls back to request.user.id if populated by upstream middleware.
 */
function getUserId(request: FastifyRequest): string | null {
  const authHeader = request.headers['authorization'] || (request.headers['Authorization'] as string);
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.substring(7).trim();
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      if (decoded && decoded.sub) {
        return decoded.sub;
      }
    } catch (e) {
      // Token verification failed
    }
  }

  if ((request as any).user && (request as any).user.id) {
    return (request as any).user.id;
  }

  return null;
}

/**
 * Register station bookmark routes on the fastify instance.
 */
export function registerStationBookmarkRoutes(server: FastifyInstance) {
  
  // 1. POST /api/ev/bookmarks - Bookmark/Save a station
  server.post(
    '/api/ev/bookmarks',
    {
      schema: <any>{
        tags: ['EV Bookmarks'],
        summary: 'Bookmark a station',
        body: {
          type: 'object',
          required: ['stationId'],
          properties: {
            stationId: { type: 'string' },
          },
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const userId = getUserId(request);
        if (!userId) {
          return reply.code(401).send({ message: 'Unauthorized. Valid token required.' });
        }

        const { stationId } = request.body as any;
        if (!stationId) {
          return reply.code(400).send({ message: 'Station ID is required.' });
        }

        // Check if the station exists
        const station = await Station.findByPk(stationId);
        if (!station) {
          return reply.code(404).send({ message: 'Station not found.' });
        }

        // Check if already bookmarked
        const existing = await Favourite.findOne({ where: { userId, stationId } });
        if (existing) {
          return reply.send({
            message: 'Station is already bookmarked.',
            bookmark: existing,
          });
        }

        // Create new bookmark record
        const bookmark = await Favourite.create({
          id: crypto.randomUUID(),
          userId,
          stationId,
        });

        return reply.code(201).send({
          message: 'Station bookmarked successfully.',
          bookmark,
        });
      } catch (error: any) {
        server.log.error(error);
        return reply.code(500).send({ message: error.message });
      }
    },
  );

  // 2. DELETE /api/ev/bookmarks/:id - Remove a bookmark
  server.delete(
    '/api/ev/bookmarks/:id',
    {
      schema: <any>{
        tags: ['EV Bookmarks'],
        summary: 'Remove a station bookmark',
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string' },
          },
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const userId = getUserId(request);
        if (!userId) {
          return reply.code(401).send({ message: 'Unauthorized. Valid token required.' });
        }

        const { id } = request.params as any;
        const bookmark = await Favourite.findByPk(id);

        if (!bookmark) {
          return reply.code(404).send({ message: 'Bookmark not found.' });
        }

        // Verify that this bookmark belongs to the user requesting deletion
        if (bookmark.userId !== userId) {
          return reply.code(403).send({ message: 'Forbidden. You do not own this bookmark.' });
        }

        await bookmark.destroy();

        return reply.send({
          message: 'Bookmark removed successfully.',
        });
      } catch (error: any) {
        server.log.error(error);
        return reply.code(500).send({ message: error.message });
      }
    },
  );

  // 3. GET /api/ev/bookmarks - Get all bookmarked stations for the authenticated user
  server.get(
    '/api/ev/bookmarks',
    {
      schema: <any>{
        tags: ['EV Bookmarks'],
        summary: 'Get all bookmarked stations',
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const userId = getUserId(request);
        if (!userId) {
          return reply.code(401).send({ message: 'Unauthorized. Valid token required.' });
        }

        // Retrieve user's favourites
        const favourites = await Favourite.findAll({
          where: { userId },
          order: [['createdAt', 'DESC']],
        });

        const stationIds = favourites.map((f) => f.stationId);
        if (stationIds.length === 0) {
          return reply.send([]);
        }

        // Get details of bookmarked stations
        const stations = await Station.findAll({
          where: {
            id: stationIds,
          },
        });

        const favMap = new Map(favourites.map((f) => [f.stationId, f.id]));
        const response = stations.map((s) => {
          const stationJson = s.toJSON() as any;
          return {
            ...stationJson,
            favouriteId: favMap.get(s.id),
            isFavourite: true,
          };
        });

        return reply.send(response);
      } catch (error: any) {
        server.log.error(error);
        return reply.code(500).send({ message: error.message });
      }
    },
  );

  // 4. GET /api/ev/bookmarks/check/:stationId - Check if a station is bookmarked by the user
  server.get(
    '/api/ev/bookmarks/check/:stationId',
    {
      schema: <any>{
        tags: ['EV Bookmarks'],
        summary: 'Check if a station is bookmarked',
        params: {
          type: 'object',
          required: ['stationId'],
          properties: {
            stationId: { type: 'string' },
          },
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const userId = getUserId(request);
        if (!userId) {
          return reply.code(401).send({ message: 'Unauthorized. Valid token required.' });
        }

        const { stationId } = request.params as any;
        const bookmark = await Favourite.findOne({
          where: { userId, stationId },
        });

        return reply.send({
          isBookmarked: !!bookmark,
          favouriteId: bookmark ? bookmark.id : null,
        });
      } catch (error: any) {
        server.log.error(error);
        return reply.code(500).send({ message: error.message });
      }
    },
  );
}
