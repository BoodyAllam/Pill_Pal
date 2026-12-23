import { PARAM_LIMITS } from '../constants.js';
import { unprocessable } from '../errors.js';
import { audit } from '../services/audit.js';
import { StatusEventBus } from './status-observer.js';

const SINGLETON_KEY = Symbol('SystemConfiguration');

/**
 * GoF Singleton Pattern (Creational):
 * Ensures one authoritative configuration access point for PillPal business parameters
 * (FR-ADM-02, NFR-MNT-04, BR-06) shared by ListingService, RequestService,
 * ReviewService, and ExpirationJob.
 */
export class SystemConfiguration {
  static #instance = null;

  constructor(token) {
    if (token !== SINGLETON_KEY) {
      throw new Error('SystemConfiguration is a Singleton; use SystemConfiguration.getInstance()');
    }
    this.lastUpdatedAt = null;
  }

  static getInstance() {
    if (!SystemConfiguration.#instance) {
      SystemConfiguration.#instance = new SystemConfiguration(SINGLETON_KEY);
    }
    return SystemConfiguration.#instance;
  }

  async getParameters(repo) {
    return repo.getParams();
  }

  async updateParameter(ctx, admin, patch) {
    for (const [k, v] of Object.entries(patch)) {
      const lim = PARAM_LIMITS[k];
      if (!lim) throw unprocessable('ERR_PARAM_UNKNOWN', `Unknown parameter ${k}`);
      if (!Number.isInteger(v) || v < lim[0] || v > lim[1]) {
        throw unprocessable('ERR_PARAM_RANGE', `${k} must be between ${lim[0]} and ${lim[1]}`);
      }
    }
    const before = await ctx.repo.getParams();
    const after = await ctx.repo.setParams(patch);
    this.lastUpdatedAt = ctx.clock?.iso() ?? new Date().toISOString();
    await audit(ctx, admin, 'PARAMS_CHANGED', 'PARAMS', null, { before, after });
    await StatusEventBus.getInstance().notifyObservers({
      entityType: 'PARAMS',
      entityId: 'system',
      fromStatus: null,
      toStatus: 'UPDATED',
      actor: admin,
      details: { before, after },
      ctx,
    });
    return after;
  }
}
