export type NavRoute =
  | 'overview'
  | 'customers'
  | 'consent'
  | 'discovery'
  | 'lineage'
  | 'erasure'
  | 'retention'
  | 'breach'
  | 'incidents'
  | 'audit'
  | 'settings';

export type DataSourceKind = 'live' | 'snapshot' | 'demo';

export interface SeedUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  dob: string;
  city: string;
  pincode: string;
  address: string;
  created_at: string;
  age: number;
  isMinor: boolean;
  inMarketing: boolean;
  marketingSegment: string | null;
  marketingPhone: string | null;
  orderCount: number;
  ticketCount: number;
  appLogCount: number;
  accessLogCount: number;
  analyticsCount: number;
  exportCount: number;
  inCache: boolean;
  inBackup: boolean;
  storageLocationsCount: number;
  phoneFormats: string[];
  lastActivity: string;
}

export interface SeedOrder {
  id: number;
  user_id: string;
  item: string;
  amount: number;
  status: 'delivered' | 'shipped' | 'cancelled' | string;
  ship_address: string;
  ship_phone: string;
  created_at: string;
}

export interface SeedTicket {
  id: number;
  user_id: string;
  subject: string;
  message: string;
  created_at: string;
}

export interface SeedMarketingEntry {
  email: string;
  name: string;
  phone: string;
  segment: string;
}

export interface SeedAnalyticsEvent {
  event: string;
  user: string;
  device: string;
  phone_hash_hint: string;
  city: string;
  ts: string;
  sourceFile: string;
}

export interface SeedCacheEntry {
  name: string;
  email: string;
  cart: string[];
}

export interface SeedAppLogEntry {
  line: number;
  ts: string;
  level: string;
  event: string;
  userId: string | null;
  phoneFormat: string | null;
  raw: string;
}

export interface SeedAccessLogEntry {
  line: number;
  ts: string;
  actor: string;
  method: string;
  path: string;
  rows: number;
  userId: string | null;
  raw: string;
}

export interface SeedSnapshot {
  source: string;
  generatedAt: string;
  files: {
    database: { path: string; sizeBytes: number; tables: string[] };
    appLog: { path: string; sizeBytes: number; lines: number };
    accessLog: { path: string; sizeBytes: number; lines: number };
    analytics: { path: string; files: number; events: number };
    exports: { path: string; sizeBytes: number; records: number };
    cache: { path: string; sizeBytes: number; records: number };
    backups: { path: string; sizeBytes: number; records: number };
  };
  summary: {
    totalUsers: number;
    totalOrders: number;
    totalTickets: number;
    totalMarketingList: number;
    totalAnalyticsEvents: number;
    totalCacheSessions: number;
    totalBackupRecords: number;
    totalExportRecords: number;
    totalAppLogLines: number;
    totalAccessLogLines: number;
    minorsCount: number;
    usersInExports: number;
    usersInAnalytics: number;
    usersInAppLogs: number;
    usersInAccessLogs: number;
    cityCounts: Record<string, number>;
    segmentCounts: Record<string, number>;
    orderStatusCounts: Record<string, number>;
    phoneFormatTotals: Record<string, number>;
    appLogEvents: Record<string, number>;
    staffAccessCounts: Record<string, number>;
    analyticsByMonth: Record<string, number>;
  };
  users: SeedUser[];
  orders: SeedOrder[];
  tickets: SeedTicket[];
  marketingList: SeedMarketingEntry[];
  analytics: SeedAnalyticsEvent[];
  cache: Record<string, SeedCacheEntry>;
  appLogs: SeedAppLogEntry[];
  accessLogs: SeedAccessLogEntry[];
}

export type ConsentPurposeId =
  | 'order_fulfilment'
  | 'customer_support'
  | 'marketing'
  | 'analytics'
  | 'third_party';

export type ConsentStatus = 'granted' | 'withdrawn' | 'pending';

export interface ConsentPurposeDef {
  id: ConsentPurposeId;
  label: string;
  description: string;
  lawfulBasis: string;
  dataFields: string[];
  required: boolean;
}

export interface ConsentRecord {
  userId: string;
  purposeId: ConsentPurposeId;
  status: ConsentStatus;
  grantedAt: string | null;
  updatedAt: string;
  source: 'inferred_from_seed' | 'local_preview';
  history: { ts: string; action: ConsentStatus; note: string }[];
}

export type StorageLocationKey =
  | 'sqlite_db'
  | 'app_logs'
  | 'access_logs'
  | 'cache'
  | 'analytics'
  | 'exports'
  | 'backups';

export type ErasureStageStatus = 'completed' | 'pending' | 'processing' | 'failed' | 'manual_review';

export interface ErasureStorageStep {
  key: StorageLocationKey;
  label: string;
  path: string;
  recordsFound: number;
  status: ErasureStageStatus;
  method: string;
  note: string;
}

export interface ErasureRequest {
  id: string;
  userId: string;
  customerName: string;
  requestedAt: string;
  updatedAt: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  currentStage: 1 | 2 | 3 | 4 | 5 | 6;
  reason: string;
  storageSteps: ErasureStorageStep[];
  verificationSummary: string;
  isDemoPreview: true;
}

export interface RetentionPolicy {
  id: string;
  name: string;
  category: string;
  storagePath: string;
  retentionDays: number;
  advanceNoticeDays: number;
  expiryAction: 'Delete' | 'Anonymise' | 'Archive & Review' | 'Manual Review';
  nextExpiry: string;
  lastExecution: string;
  affectedRecords: number;
  status: 'active' | 'scheduled' | 'due_soon' | 'failed';
  taskOutcome: 'completed' | 'pending' | 'failed';
}

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export interface SecurityIncident {
  id: string;
  severity: Severity;
  title: string;
  reason: string;
  actor: string;
  action: string;
  resource: string;
  recordsAccessed: number;
  detectedAt: string;
  affectedCustomerIds: string[];
  exposedFields: string[];
  status: 'open' | 'investigating' | 'contained' | 'resolved';
  source: 'demo_preview' | 'live_seed_export';
  timeline: { ts: string; title: string; detail: string; actor: string }[];
  notes: string;
}

export interface AuditEvent {
  seq: number;
  id: string;
  type: 'consent' | 'erasure' | 'security' | 'discovery' | 'retention' | 'access';
  actor: string;
  summary: string;
  subjectId: string | null;
  ts: string;
  prevHash: string;
  hash: string;
  status: 'unverified' | 'valid' | 'tampered';
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'error' | 'warning' | 'info';
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  ts: string;
  tone: 'warning' | 'danger' | 'info' | 'success';
  route: NavRoute;
  unread: boolean;
}

export interface LiveApiState {
  status: 'checking' | 'online' | 'offline';
  checkedAt: string | null;
  endpoint: string;
  error: string | null;
  liveOrderCountFor402: number | null;
}
