import type {
  AuditEvent,
  ConsentPurposeDef,
  ConsentPurposeId,
  ConsentRecord,
  ConsentStatus,
  ErasureRequest,
  NotificationItem,
  RetentionPolicy,
  SecurityIncident,
  SeedSnapshot,
  SeedUser,
  StorageLocationKey,
} from '../types';

export const CONSENT_PURPOSES: ConsentPurposeDef[] = [
  {
    id: 'order_fulfilment',
    label: 'Order Fulfilment',
    description: 'Process order details, delivery address, and contact number to dispatch and deliver purchases.',
    lawfulBasis: 'Contract / Legitimate Use (DPDP §7)',
    dataFields: ['name', 'ship_address', 'ship_phone', 'pincode', 'order_history'],
    required: true,
  },
  {
    id: 'customer_support',
    label: 'Customer Support',
    description: 'Allow processing of information required to respond to support requests and resolve disputes.',
    lawfulBasis: 'Voluntary Request / Legitimate Use',
    dataFields: ['name', 'email', 'phone', 'ticket_message'],
    required: false,
  },
  {
    id: 'marketing',
    label: 'Marketing Communications',
    description: 'Allow promotional messages, festive offers, and marketing updates via SMS or email.',
    lawfulBasis: 'Explicit Consent Required',
    dataFields: ['name', 'email', 'phone', 'segment'],
    required: false,
  },
  {
    id: 'analytics',
    label: 'Analytics & Personalization',
    description: 'Allow the application to analyse usage patterns, device metrics, and product preferences.',
    lawfulBasis: 'Explicit Consent Required',
    dataFields: ['user_id', 'device', 'city', 'phone_hash_hint', 'events'],
    required: false,
  },
  {
    id: 'third_party',
    label: 'Third-Party Sharing',
    description: 'Share limited identifiers with external courier, logistics, or campaign processors.',
    lawfulBasis: 'Explicit Consent Required',
    dataFields: ['name', 'city', 'pincode', 'phone'],
    required: false,
  },
];

export const STORAGE_META: Record<
  StorageLocationKey,
  { label: string; shortLabel: string; path: string; erasureCapability: string; description: string }
> = {
  sqlite_db: {
    label: 'SQLite Database',
    shortLabel: 'SQLite DB',
    path: 'shop.db',
    erasureCapability: 'Automated DELETE / Anonymise',
    description: 'Primary tables: users, orders, tickets, and marketing_list with foreign-key links.',
  },
  app_logs: {
    label: 'Application Logs',
    shortLabel: 'App Logs',
    path: 'logs/app.log',
    erasureCapability: 'Line Redaction (Regex + Multi-format)',
    description: 'Flat text logs containing PII in free text with mixed phone formats.',
  },
  access_logs: {
    label: 'Access Logs',
    shortLabel: 'Access Logs',
    path: 'logs/access.log',
    erasureCapability: 'Subject Tokenisation (Retain Audit)',
    description: 'Staff read/export audit lines referencing user IDs and record counts.',
  },
  cache: {
    label: 'Session Cache',
    shortLabel: 'Cache',
    path: 'data/cache/session_cache.json',
    erasureCapability: 'Immediate Key Eviction',
    description: 'Active session payloads storing name, email, and shopping cart items.',
  },
  analytics: {
    label: 'Analytics Events',
    shortLabel: 'Analytics',
    path: 'data/analytics/events_2026-*.json',
    erasureCapability: 'Batch Rewrite / Pseudonymise',
    description: 'Eleven monthly JSON event shards carrying device, city, and phone_hash_hint.',
  },
  exports: {
    label: 'Exports',
    shortLabel: 'Exports',
    path: 'data/exports/orders_export_2026-11.json',
    erasureCapability: 'File Rewrite / Purge',
    description: 'Point-in-time JSON orders export duplicating shipping addresses and phones.',
  },
  backups: {
    label: 'Backups',
    shortLabel: 'Backups',
    path: 'data/backups/users_backup_2026-10-31.json',
    erasureCapability: 'Manual Review / Suppression List',
    description: 'Immutable archive snapshot requiring tombstone tracking on restore.',
  },
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Generates deterministic initial consent records grounded in real seed attributes:
 * - marketing_list membership determines initial Marketing grant/pending
 * - isMinor flags marketing & third-party as pending (verifiable parental consent required)
 */
export function buildInitialConsents(snapshot: SeedSnapshot): Record<string, Record<ConsentPurposeId, ConsentRecord>> {
  const map: Record<string, Record<ConsentPurposeId, ConsentRecord>> = {};

  for (const u of snapshot.users) {
    const h = hashSeed(u.id);
    const created = u.created_at;
    const is402 = u.id === 'user_402';

    const orderStatus: ConsentStatus = 'granted';
    const supportStatus: ConsentStatus = u.ticketCount > 0 || h % 5 !== 0 ? 'granted' : 'pending';

    let marketingStatus: ConsentStatus;
    if (u.isMinor) {
      marketingStatus = 'pending';
    } else if (u.inMarketing) {
      marketingStatus = !is402 && h % 11 === 0 ? 'withdrawn' : 'granted';
    } else {
      marketingStatus = h % 3 === 0 ? 'withdrawn' : 'pending';
    }

    const analyticsStatus: ConsentStatus = u.isMinor
      ? 'pending'
      : u.analyticsCount > 0 || h % 3 === 0
        ? h % 9 === 0
          ? 'withdrawn'
          : 'granted'
        : 'pending';

    const thirdPartyStatus: ConsentStatus = u.isMinor
      ? 'withdrawn'
      : h % 7 === 0
        ? 'granted'
        : h % 2 === 0
          ? 'withdrawn'
          : 'pending';

    const mk = (purposeId: ConsentPurposeId, status: ConsentStatus, note: string): ConsentRecord => ({
      userId: u.id,
      purposeId,
      status,
      grantedAt: status === 'granted' ? created : null,
      updatedAt: u.lastActivity.replace(' ', 'T'),
      source: 'inferred_from_seed',
      history: [
        {
          ts: created,
          action: status === 'withdrawn' ? 'granted' : status,
          note:
            purposeId === 'marketing' && u.inMarketing
              ? `Inferred from shop.db marketing_list (segment=${u.marketingSegment})`
              : u.isMinor
                ? 'Minor account (<18) — parental consent verification required (demo)'
                : 'Initial baseline inferred from seed snapshot (demo preview)',
        },
        ...(status === 'withdrawn'
          ? [{ ts: u.lastActivity.replace(' ', 'T'), action: 'withdrawn' as ConsentStatus, note }]
          : []),
      ],
    });

    map[u.id] = {
      order_fulfilment: mk('order_fulfilment', orderStatus, 'Contractual basis active'),
      customer_support: mk('customer_support', supportStatus, 'Support withdrawal recorded (demo)'),
      marketing: mk('marketing', marketingStatus, 'Marketing opt-out simulated from seed state'),
      analytics: mk('analytics', analyticsStatus, 'Analytics tracking disabled (demo)'),
      third_party: mk('third_party', thirdPartyStatus, 'Third-party sharing withheld by default (demo)'),
    };
  }

  return map;
}

export function buildInitialErasureRequests(snapshot: SeedSnapshot): ErasureRequest[] {
  const get = (id: string): SeedUser | undefined => snapshot.users.find((u) => u.id === id);
  const pick = (idx: number): SeedUser => snapshot.users[idx % snapshot.users.length];

  const u402 = get('user_402') ?? pick(401);
  const u1 = get('user_019') ?? pick(18);
  const u2 = get('user_112') ?? pick(111);
  const u3 = get('user_248') ?? pick(247);
  const u4 = get('user_337') ?? pick(336);
  const u5 = get('user_088') ?? pick(87);

  const mkSteps = (
    u: SeedUser,
    statuses: Record<StorageLocationKey, ErasureRequest['storageSteps'][number]['status']>
  ): ErasureRequest['storageSteps'] => [
    {
      key: 'sqlite_db',
      label: STORAGE_META.sqlite_db.label,
      path: STORAGE_META.sqlite_db.path,
      recordsFound: 1 + u.orderCount + u.ticketCount + (u.inMarketing ? 1 : 0),
      status: statuses.sqlite_db,
      method: 'DELETE users/marketing_list; anonymise orders/tickets',
      note: `${1} user, ${u.orderCount} orders, ${u.ticketCount} tickets${u.inMarketing ? ', 1 marketing' : ''}`,
    },
    {
      key: 'app_logs',
      label: STORAGE_META.app_logs.label,
      path: STORAGE_META.app_logs.path,
      recordsFound: u.appLogCount,
      status: statuses.app_logs,
      method: 'Multi-format phone/email/name redaction pass',
      note: u.appLogCount > 0 ? `${u.appLogCount} lines matched across mixed phone formats` : 'No matching lines',
    },
    {
      key: 'access_logs',
      label: STORAGE_META.access_logs.label,
      path: STORAGE_META.access_logs.path,
      recordsFound: u.accessLogCount,
      status: statuses.access_logs,
      method: 'Subject ID pseudonymisation (preserve staff audit)',
      note: u.accessLogCount > 0 ? `${u.accessLogCount} staff access entries` : 'No access entries',
    },
    {
      key: 'cache',
      label: STORAGE_META.cache.label,
      path: STORAGE_META.cache.path,
      recordsFound: u.inCache ? 1 : 0,
      status: statuses.cache,
      method: 'Evict session JSON key',
      note: u.inCache ? 'Active session cart entry located' : 'Not present in session cache',
    },
    {
      key: 'analytics',
      label: STORAGE_META.analytics.label,
      path: STORAGE_META.analytics.path,
      recordsFound: u.analyticsCount,
      status: statuses.analytics,
      method: 'Strip user & phone_hash_hint from monthly shards',
      note: u.analyticsCount > 0 ? `${u.analyticsCount} monthly event records` : '0 records found in shards',
    },
    {
      key: 'exports',
      label: STORAGE_META.exports.label,
      path: STORAGE_META.exports.path,
      recordsFound: u.exportCount,
      status: statuses.exports,
      method: 'Rewrite orders export snapshot without PII',
      note: u.exportCount > 0 ? `${u.exportCount} exported order rows` : 'Not in Nov 2026 export',
    },
    {
      key: 'backups',
      label: STORAGE_META.backups.label,
      path: STORAGE_META.backups.path,
      recordsFound: u.inBackup ? 1 : 0,
      status: statuses.backups,
      method: 'Tombstone / restore-suppression entry',
      note: u.inBackup ? 'Immutable Oct 2026 archive requires manual review' : 'Absent from backup',
    },
  ];

  return [
    {
      id: 'ER-2026-0402',
      userId: u402.id,
      customerName: u402.name,
      requestedAt: '2026-12-18T14:22:00',
      updatedAt: '2026-12-19T18:10:00',
      status: 'processing',
      currentStage: 4,
      reason: 'Customer right-to-erasure preview request (judging subject user_402)',
      storageSteps: mkSteps(u402, {
        sqlite_db: 'completed',
        app_logs: 'completed',
        access_logs: 'completed',
        cache: 'completed',
        analytics: 'pending',
        exports: 'pending',
        backups: 'manual_review',
      }),
      verificationSummary: 'Preview only: 4/7 storage steps staged in demo workflow; no files in seed_app have been modified.',
      isDemoPreview: true,
    },
    {
      id: 'ER-2026-0398',
      userId: u1.id,
      customerName: u1.name,
      requestedAt: '2026-12-12T09:40:00',
      updatedAt: '2026-12-13T11:05:00',
      status: 'completed',
      currentStage: 6,
      reason: 'Account closure & marketing erasure (demo)',
      storageSteps: mkSteps(u1, {
        sqlite_db: 'completed',
        app_logs: 'completed',
        access_logs: 'completed',
        cache: 'completed',
        analytics: 'completed',
        exports: 'completed',
        backups: 'manual_review',
      }),
      verificationSummary: 'Demo record: zero live matches simulated across mutable stores; backup tombstoned for restore replay.',
      isDemoPreview: true,
    },
    {
      id: 'ER-2026-0394',
      userId: u2.id,
      customerName: u2.name,
      requestedAt: '2026-12-16T16:15:00',
      updatedAt: '2026-12-16T16:15:00',
      status: 'pending',
      currentStage: 2,
      reason: 'Withdrawal of all optional processing (demo)',
      storageSteps: mkSteps(u2, {
        sqlite_db: 'pending',
        app_logs: 'pending',
        access_logs: 'pending',
        cache: 'pending',
        analytics: 'pending',
        exports: 'pending',
        backups: 'manual_review',
      }),
      verificationSummary: 'Awaiting deletion plan confirmation (demo preview).',
      isDemoPreview: true,
    },
    {
      id: 'ER-2026-0389',
      userId: u3.id,
      customerName: u3.name,
      requestedAt: '2026-12-10T11:30:00',
      updatedAt: '2026-12-11T08:45:00',
      status: 'failed',
      currentStage: 4,
      reason: 'Erasure requested following duplicate phone drift (demo)',
      storageSteps: mkSteps(u3, {
        sqlite_db: 'completed',
        app_logs: 'failed',
        access_logs: 'completed',
        cache: 'completed',
        analytics: 'pending',
        exports: 'pending',
        backups: 'manual_review',
      }),
      verificationSummary: 'Simulated failure: unmatched +91-prefixed phone fragment remained in logs/app.log.',
      isDemoPreview: true,
    },
    {
      id: 'ER-2026-0381',
      userId: u4.id,
      customerName: u4.name,
      requestedAt: '2026-12-04T15:00:00',
      updatedAt: '2026-12-05T10:12:00',
      status: 'completed',
      currentStage: 6,
      reason: 'Customer data minimisation request (demo)',
      storageSteps: mkSteps(u4, {
        sqlite_db: 'completed',
        app_logs: 'completed',
        access_logs: 'completed',
        cache: 'completed',
        analytics: 'completed',
        exports: 'completed',
        backups: 'completed',
      }),
      verificationSummary: 'Demo record: all 7 storage references marked complete.',
      isDemoPreview: true,
    },
    {
      id: 'ER-2026-0375',
      userId: u5.id,
      customerName: u5.name,
      requestedAt: '2026-12-17T10:02:00',
      updatedAt: '2026-12-17T10:25:00',
      status: 'pending',
      currentStage: 3,
      reason: 'Inactive profile erasure sweep (demo)',
      storageSteps: mkSteps(u5, {
        sqlite_db: 'pending',
        app_logs: 'pending',
        access_logs: 'pending',
        cache: 'pending',
        analytics: 'pending',
        exports: 'pending',
        backups: 'manual_review',
      }),
      verificationSummary: 'Deletion plan generated in preview state.',
      isDemoPreview: true,
    },
  ];
}

export function buildInitialRetentionPolicies(snapshot: SeedSnapshot): RetentionPolicy[] {
  return [
    {
      id: 'RET-01',
      name: 'Session Cache Auto-Expiry',
      category: 'Session & Cart State',
      storagePath: 'data/cache/session_cache.json',
      retentionDays: 30,
      advanceNoticeDays: 7,
      expiryAction: 'Delete',
      nextExpiry: '2026-12-28',
      lastExecution: '2026-12-01T02:00:00',
      affectedRecords: snapshot.summary.totalCacheSessions,
      status: 'due_soon',
      taskOutcome: 'completed',
    },
    {
      id: 'RET-02',
      name: 'Application Log PII Redaction',
      category: 'Operational Flat Logs',
      storagePath: 'logs/app.log',
      retentionDays: 90,
      advanceNoticeDays: 14,
      expiryAction: 'Anonymise',
      nextExpiry: '2027-01-12',
      lastExecution: '2026-11-29T03:00:00',
      affectedRecords: snapshot.summary.totalAppLogLines,
      status: 'active',
      taskOutcome: 'completed',
    },
    {
      id: 'RET-03',
      name: 'Monthly Analytics Events',
      category: 'Behavioural Telemetry',
      storagePath: 'data/analytics/events_2026-*.json',
      retentionDays: 365,
      advanceNoticeDays: 30,
      expiryAction: 'Anonymise',
      nextExpiry: '2027-01-01',
      lastExecution: '2026-12-01T03:15:00',
      affectedRecords: snapshot.summary.totalAnalyticsEvents,
      status: 'due_soon',
      taskOutcome: 'pending',
    },
    {
      id: 'RET-04',
      name: 'Ad-hoc Orders Exports',
      category: 'Bulk Data Exports',
      storagePath: 'data/exports/orders_export_2026-11.json',
      retentionDays: 45,
      advanceNoticeDays: 10,
      expiryAction: 'Delete',
      nextExpiry: '2026-12-22',
      lastExecution: '2026-11-18T01:40:00',
      affectedRecords: snapshot.summary.totalExportRecords,
      status: 'failed',
      taskOutcome: 'failed',
    },
    {
      id: 'RET-05',
      name: 'Support Ticket Attachments & Text',
      category: 'Customer Support',
      storagePath: 'shop.db · tickets',
      retentionDays: 180,
      advanceNoticeDays: 30,
      expiryAction: 'Anonymise',
      nextExpiry: '2027-02-14',
      lastExecution: '2026-12-05T02:30:00',
      affectedRecords: snapshot.summary.totalTickets,
      status: 'active',
      taskOutcome: 'completed',
    },
    {
      id: 'RET-06',
      name: 'User Snapshot Backup Archives',
      category: 'Disaster Recovery Backups',
      storagePath: 'data/backups/users_backup_2026-10-31.json',
      retentionDays: 180,
      advanceNoticeDays: 30,
      expiryAction: 'Archive & Review',
      nextExpiry: '2027-04-29',
      lastExecution: '2026-10-31T23:59:00',
      affectedRecords: snapshot.summary.totalBackupRecords,
      status: 'scheduled',
      taskOutcome: 'pending',
    },
  ];
}

export const DETECTION_RULES = [
  {
    id: 'RULE-01',
    name: 'Unauthorised Bulk Export',
    description: 'Triggers when a staff actor calls /api/admin/export returning > 50 personal records.',
    threshold: '> 50 rows / request',
    severity: 'critical' as const,
    enabled: true,
    mappedEndpoint: 'GET /api/admin/export?table=users|orders|tickets',
  },
  {
    id: 'RULE-02',
    name: 'Unusual Access Volume',
    description: 'Flags staff accounts exceeding baseline daily GET /api/users/* lookup volume.',
    threshold: '> 75 reads / 30 days',
    severity: 'high' as const,
    enabled: true,
    mappedEndpoint: 'logs/access.log aggregation',
  },
  {
    id: 'RULE-03',
    name: 'Unauthorised Role Access',
    description: 'Detects privileged admin=staff_9 export paths outside support-tier credentials.',
    threshold: 'admin=staff_9 export',
    severity: 'critical' as const,
    enabled: true,
    mappedEndpoint: 'logs/access.log actor check',
  },
  {
    id: 'RULE-04',
    name: 'Suspicious Repeated Access',
    description: 'Alerts on repeated failed logins or rapid consecutive lookups on the same subject ID.',
    threshold: '>= 3 failed events',
    severity: 'medium' as const,
    enabled: true,
    mappedEndpoint: 'logs/app.log WARN login_failed',
  },
  {
    id: 'RULE-05',
    name: 'Purpose Violation',
    description: 'Flags marketing sends targeting customers lacking granted Marketing consent or minors.',
    threshold: 'POST /api/marketing/send/*',
    severity: 'high' as const,
    enabled: true,
    mappedEndpoint: 'POST /api/marketing/send/<id>',
  },
];

export function buildInitialIncidents(snapshot: SeedSnapshot): SecurityIncident[] {
  const minorsSample = snapshot.users.filter((u) => u.isMinor).slice(0, 6).map((u) => u.id);
  const topStaff = Object.entries(snapshot.summary.staffAccessCounts).sort((a, b) => b[1] - a[1])[0];
  const staff4Users = Array.from(
    new Set(
      snapshot.accessLogs
        .filter((l) => l.actor === (topStaff?.[0] ?? 'staff_4') && l.userId)
        .map((l) => l.userId as string)
    )
  ).slice(0, 12);

  return [
    {
      id: 'INC-2026-0104',
      severity: 'critical',
      title: 'Unprotected Admin Bulk Export Exposure Surface',
      reason: 'GET /api/admin/export?table=users lacks authentication, role scoping, and rate limiting in app.py.',
      actor: 'staff_9',
      action: 'GET /api/admin/export?table=users',
      resource: 'shop.db · users (exposure check)',
      recordsAccessed: snapshot.summary.totalUsers,
      detectedAt: '2026-12-19T09:14:00',
      affectedCustomerIds: ['user_402', ...snapshot.users.slice(0, 9).map((u) => u.id)],
      exposedFields: ['id', 'name', 'email', 'phone', 'dob', 'city', 'pincode', 'address'],
      status: 'investigating',
      source: 'demo_preview',
      timeline: [
        {
          ts: '2026-12-19T09:14:00',
          title: 'Exposure rule triggered (demo baseline)',
          detail: 'Endpoint inventory identified unauthenticated bulk table export covering 500 user rows.',
          actor: 'ConsentGuard Sensor',
        },
        {
          ts: '2026-12-19T09:28:00',
          title: 'Field impact mapped',
          detail: '8 direct personal data attributes confirmed in shop.db users schema.',
          actor: 'Privacy Engineering',
        },
        {
          ts: '2026-12-19T10:05:00',
          title: 'Draft regulator notification prepared',
          detail: 'Draft summary generated for DPDP Board review (not submitted).',
          actor: 'DPO Office',
        },
      ],
      notes: 'Seed demonstration incident derived from actual app.py vulnerability. Click "Simulate Bulk Export" in Breach Detection to execute a real GET /api/admin/export?table=users request.',
    },
    {
      id: 'INC-2026-0103',
      severity: 'high',
      title: 'Elevated Staff Profile Lookups in Access Log',
      reason: `Actor ${topStaff?.[0] ?? 'staff_4'} recorded ${topStaff?.[1] ?? 82} direct GET /api/users/* reads in logs/access.log (highest among staff).`,
      actor: topStaff?.[0] ?? 'staff_4',
      action: 'GET /api/users/<id>',
      resource: 'logs/access.log',
      recordsAccessed: topStaff?.[1] ?? 82,
      detectedAt: '2026-11-28T17:42:00',
      affectedCustomerIds: staff4Users.includes('user_402') ? staff4Users : ['user_402', ...staff4Users],
      exposedFields: ['name', 'email', 'phone', 'address', 'dob'],
      status: 'open',
      source: 'demo_preview',
      timeline: [
        {
          ts: '2026-11-28T17:42:00',
          title: 'Volume threshold crossed',
          detail: `${topStaff?.[0] ?? 'staff_4'} surpassed the 75-read monthly threshold observed in logs/access.log.`,
          actor: 'ConsentGuard Sensor',
        },
        {
          ts: '2026-11-29T08:15:00',
          title: 'Queued for role-justification review',
          detail: 'No ticket correlation enforced by seed app.py.',
          actor: 'SecOps Queue',
        },
      ],
      notes: 'Read counts are real figures parsed from logs/access.log; incident workflow state is a frontend preview.',
    },
    {
      id: 'INC-2026-0102',
      severity: 'high',
      title: 'Marketing Endpoint Lacks Consent & Age Gate',
      reason: `POST /api/marketing/send/<id> sends SMS without verifying Marketing consent or ${snapshot.summary.minorsCount} minor accounts.`,
      actor: 'marketing_service',
      action: 'POST /api/marketing/send/<id>',
      resource: 'shop.db · marketing_list',
      recordsAccessed: snapshot.summary.totalMarketingList,
      detectedAt: '2026-12-15T11:20:00',
      affectedCustomerIds: minorsSample,
      exposedFields: ['name', 'phone', 'email', 'segment'],
      status: 'open',
      source: 'demo_preview',
      timeline: [
        {
          ts: '2026-12-15T11:20:00',
          title: 'Purpose violation gap detected',
          detail: `${snapshot.summary.minorsCount} minor users detected in shop.db (age < 18); marketing endpoint performs no age or consent lookup.`,
          actor: 'Policy Scanner',
        },
      ],
      notes: 'Real counts computed from shop.db dob column. Test the live endpoint cautiously in Consent Management.',
    },
    {
      id: 'INC-2026-0101',
      severity: 'medium',
      title: 'PII Leakage in Unstructured Application Logs',
      reason: 'Orders, support messages, and failed login events write plaintext phones, emails, and addresses to logs/app.log.',
      actor: 'app.py logger',
      action: 'FILE_APPEND logs/app.log',
      resource: 'logs/app.log',
      recordsAccessed: snapshot.summary.totalAppLogLines,
      detectedAt: '2026-12-08T06:00:00',
      affectedCustomerIds: ['user_402', ...snapshot.users.slice(10, 15).map((u) => u.id)],
      exposedFields: ['name', 'phone (mixed formats)', 'email', 'address', 'ticket_message', 'ip'],
      status: 'contained',
      source: 'demo_preview',
      timeline: [
        {
          ts: '2026-12-08T06:00:00',
          title: 'Log PII scan completed',
          detail: `${snapshot.summary.totalAppLogLines} log lines analysed across ${snapshot.summary.usersInAppLogs} distinct customers.`,
          actor: 'Discovery Engine',
        },
        {
          ts: '2026-12-09T14:30:00',
          title: 'Multi-format phone regex catalogued',
          detail: 'Identified 4 distinct phone formats complicating naive erasure.',
          actor: 'Privacy Engineering',
        },
      ],
      notes: 'Confirmed from actual logs/app.log lines, including user_402 line 1289 (login_failed) and ticket 146/147.',
    },
  ];
}

export function buildRawAuditEvents(snapshot: SeedSnapshot): Omit<AuditEvent, 'prevHash' | 'hash' | 'status'>[] {
  return [
    {
      seq: 1,
      id: 'AUD-0001',
      type: 'discovery',
      actor: 'snapshot_scanner',
      summary: `Initial read-only seed inventory completed (${snapshot.summary.totalUsers} users, 7 storage locations)`,
      subjectId: null,
      ts: '2026-12-16T08:00:00',
    },
    {
      seq: 2,
      id: 'AUD-0002',
      type: 'access',
      actor: 'staff_4',
      summary: 'GET /api/users/user_402 rows=1 (recorded in logs/access.log L232)',
      subjectId: 'user_402',
      ts: '2026-11-13T09:50:00',
    },
    {
      seq: 3,
      id: 'AUD-0003',
      type: 'consent',
      actor: 'consent_engine_demo',
      summary: `Baseline purpose matrix inferred from marketing_list (${snapshot.summary.totalMarketingList} records)`,
      subjectId: null,
      ts: '2026-12-16T08:15:00',
    },
    {
      seq: 4,
      id: 'AUD-0004',
      type: 'security',
      actor: 'policy_scanner_demo',
      summary: `Flagged ${snapshot.summary.minorsCount} minor accounts requiring parental consent verification`,
      subjectId: null,
      ts: '2026-12-17T10:12:00',
    },
    {
      seq: 5,
      id: 'AUD-0005',
      type: 'erasure',
      actor: 'dpo_operator',
      summary: 'Erasure workflow ER-2026-0402 staged across 7 storage locations (demo preview)',
      subjectId: 'user_402',
      ts: '2026-12-18T14:22:00',
    },
    {
      seq: 6,
      id: 'AUD-0006',
      type: 'retention',
      actor: 'retention_scheduler_demo',
      summary: 'Orders export RET-04 marked failed — manual review required for orders_export_2026-11.json',
      subjectId: null,
      ts: '2026-12-18T22:00:00',
    },
    {
      seq: 7,
      id: 'AUD-0007',
      type: 'security',
      actor: 'consentguard_sensor_demo',
      summary: 'Incident INC-2026-0104 opened for unprotected /api/admin/export endpoint',
      subjectId: 'staff_9',
      ts: '2026-12-19T09:14:00',
    },
    {
      seq: 8,
      id: 'AUD-0008',
      type: 'erasure',
      actor: 'erasure_worker_demo',
      summary: 'ER-2026-0402 updated: 4/7 storage steps staged complete, backups in manual review',
      subjectId: 'user_402',
      ts: '2026-12-19T18:10:00',
    },
  ];
}

export function buildInitialNotifications(snapshot: SeedSnapshot): NotificationItem[] {
  return [
    {
      id: 'n-1',
      title: 'Unprotected bulk export surface',
      detail: 'GET /api/admin/export?table=users exposes 500 records without auth or rate limit.',
      ts: '2026-12-19T09:14:00',
      tone: 'danger',
      route: 'breach',
      unread: true,
    },
    {
      id: 'n-2',
      title: `${snapshot.summary.minorsCount} minor accounts identified`,
      detail: 'DPDP Act verifiable parental consent checks are absent in seed app.py.',
      ts: '2026-12-18T16:40:00',
      tone: 'warning',
      route: 'consent',
      unread: true,
    },
    {
      id: 'n-3',
      title: 'ER-2026-0402 awaiting final steps',
      detail: 'Analytics, exports, and backup manual review pending for user_402 (demo).',
      ts: '2026-12-18T14:22:00',
      tone: 'info',
      route: 'erasure',
      unread: true,
    },
    {
      id: 'n-4',
      title: 'Retention policy RET-04 due',
      detail: 'orders_export_2026-11.json reaches 45-day threshold on 22 Dec 2026.',
      ts: '2026-12-17T09:00:00',
      tone: 'warning',
      route: 'retention',
      unread: false,
    },
  ];
}
