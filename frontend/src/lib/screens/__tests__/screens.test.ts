import { describe, it, expect } from 'vitest';
import { isValidElement, type ReactElement } from 'react';
import { matchRoutes } from 'react-router-dom';
import { enterpriseRoutes } from '@/app/routes/enterprise.routes';
import { platformRoutes } from '@/app/routes/platform.routes';
import { mentorRoutes } from '@/app/routes/mentor.routes';
import { legacyRedirectRoutes } from '@/app/routes/legacy-redirects';
import { RequireRole } from '@/components/guards/RequireRole';
import { RequirePermission } from '@/components/guards/RequirePermission';
import { RequireEntitlement } from '@/components/guards/RequireEntitlement';
import { RequireActiveSubscription } from '@/components/guards/RequireActiveSubscription';
import { RequireTrialOpen } from '@/components/guards/RequireTrialOpen';
import { TRIAL_LOCKED_SCREEN_IDS } from '../../trial-lock';
import { ROLES } from '../../roles';
import { ENTITLEMENTS } from '../../entitlements';

import { ENTERPRISE_SCREENS } from '../enterprise';
import { PLATFORM_SCREENS } from '../platform';
import { MENTOR_SCREENS } from '../mentor';
import type { ScreenDef } from '../types';

const PORTALS = [
  { name: 'enterprise', screens: ENTERPRISE_SCREENS, routes: enterpriseRoutes, base: '/enterprise' },
  { name: 'platform', screens: PLATFORM_SCREENS, routes: platformRoutes, base: '/platform' },
  { name: 'mentor', screens: MENTOR_SCREENS, routes: mentorRoutes, base: '/mentor' },
] as const;

/** Guard components wrapped around a route element, outermost first. */
function guardsOf(element: unknown): unknown[] {
  const guards: unknown[] = [];
  let current = element;
  while (isValidElement(current)) {
    const { type } = current as ReactElement;
    if (type !== RequireRole && type !== RequirePermission && type !== RequireEntitlement && type !== RequireActiveSubscription && type !== RequireTrialOpen) break;
    guards.push(type);
    current = (current as ReactElement<{ children: unknown }>).props.children;
  }
  return guards;
}

describe.each(PORTALS)('$name sitemap', ({ screens, routes, base }) => {
  it('has unique screen ids and paths', () => {
    const paths = screens.map((s) => s.path);
    const ids = screens.map((s) => s.id);
    expect(new Set(paths).size).toBe(paths.length);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps every path under the portal prefix', () => {
    for (const screen of screens) expect(screen.path.startsWith(`${base}/`)).toBe(true);
  });

  it.each(screens.map((s) => [s.id, s] as [string, ScreenDef]))('%s resolves to a guarded route', (_id, screen) => {
    const concretePath = screen.path.replace(/:\w+/g, 'x1');
    const route = matchRoutes(routes, concretePath)?.at(-1)?.route;
    expect(route).toBeDefined();

    const guards = guardsOf(route?.element);
    expect(guards.includes(RequireRole)).toBe(!screen.roles.includes('*'));
    expect(guards.includes(RequirePermission)).toBe(Boolean(screen.permission));
    expect(guards.includes(RequireEntitlement)).toBe(Boolean(screen.entitlement));
    expect(guards.includes(RequireActiveSubscription)).toBe(!screen.allowUnpaid);
    expect(guards.includes(RequireTrialOpen)).toBe(base === '/enterprise' && TRIAL_LOCKED_SCREEN_IDS.has(screen.id));
  });
});

describe('sitemap entitlements', () => {
  it('carries the permission and entitlement of the route', () => {
    const internalCourses = ENTERPRISE_SCREENS.find((s) => s.path === '/enterprise/internal-courses');

    expect(internalCourses?.entitlement).toBe(ENTITLEMENTS.INTERNAL_LEARNING);
  });
});

describe('expired subscription', () => {
  it('keeps billing and account screens reachable so the owner can renew', () => {
    const reachable = ENTERPRISE_SCREENS.filter((s) => s.allowUnpaid).map((s) => s.id);

    expect(reachable).toEqual(expect.arrayContaining(['OW-41', 'OW-43', 'SHR-01', 'SHR-02', 'SHR-03']));
  });

  it('blocks every learning and administration screen', () => {
    const blocked = ENTERPRISE_SCREENS.filter((s) => !s.allowUnpaid);

    expect(blocked.length).toBeGreaterThan(30);
    expect(blocked.map((s) => s.id)).not.toContain('OW-41');
  });
});

describe('role separation', () => {
  it('keeps the old practical task and evidence screens only as retired addresses', () => {
    const screens = ENTERPRISE_SCREENS.filter(({ path }) => /^\/enterprise\/(tasks|reviews)(\/|$)/.test(path));
    expect(screens.map(({ id }) => id)).toEqual(['MG-08', 'MG-09', 'MG-10', 'MG-11', 'MG-12']);
    for (const screen of screens) {
      expect(screen.status).toBe('RETIRED');
      expect(screen.permission).toBeUndefined();
    }
  });

  it('gives Đánh giá sau học to the owner (campaigns) and the department heads (tasks)', () => {
    for (const id of ['OW-48', 'OW-49', 'OW-50', 'OW-51', 'OW-52']) {
      expect(ENTERPRISE_SCREENS.find((s) => s.id === id)?.roles, id).toEqual([ROLES.OWNER]);
    }
    for (const id of ['MG-15', 'MG-17']) {
      expect(ENTERPRISE_SCREENS.find((s) => s.id === id)?.roles, id).toEqual([ROLES.MANAGER]);
    }
  });

  it('keeps commercial screens to the owner', () => {
    const billing = ENTERPRISE_SCREENS.find((s) => s.id === 'OW-41');
    expect(billing?.roles).toEqual([ROLES.OWNER]);
  });

  it('keeps platform screens strictly to the platform admin', () => {
    for (const screen of PLATFORM_SCREENS) {
      expect(screen.roles).toEqual([ROLES.PLATFORM_ADMIN]);
    }
  });

  it('keeps mentor screens in the dedicated /mentor portal separate from platform', () => {
    expect(PLATFORM_SCREENS.filter((s) => s.roles.includes(ROLES.MENTOR))).toEqual([]);
    expect(MENTOR_SCREENS.filter((s) => !s.id.startsWith('SHR')).map((s) => s.id)).toEqual(['MT-01', 'MT-02', 'MT-03', 'MT-04', 'MT-05', 'MT-06', 'MT-07', 'MT-08', 'MT-09', 'MT-10']);
    for (const screen of MENTOR_SCREENS) {
      expect(screen.roles).toEqual([ROLES.MENTOR]);
    }
    expect(PLATFORM_SCREENS.find((s) => s.id === 'PA-14')?.roles).toEqual([ROLES.PLATFORM_ADMIN]);
  });

  it('does not let any enterprise screen admit the platform or mentor role', () => {
    for (const screen of ENTERPRISE_SCREENS) {
      expect(screen.roles).not.toContain(ROLES.PLATFORM_ADMIN);
      expect(screen.roles).not.toContain(ROLES.MENTOR);
    }
  });

  it('redirects legacy /platform mentor URLs to /mentor without colliding with platformRoutes', () => {
    const combined = [...platformRoutes, ...mentorRoutes, ...legacyRedirectRoutes];
    for (const legacyPath of ['/platform/course-reviews', '/platform/course-reviews/x1', '/platform/reviews', '/platform/reviews/x1']) {
      const matched = matchRoutes(combined, legacyPath);
      expect(matched, legacyPath).toBeTruthy();
      expect(legacyRedirectRoutes).toContain(matched?.at(-1)?.route);
    }
  });
});
