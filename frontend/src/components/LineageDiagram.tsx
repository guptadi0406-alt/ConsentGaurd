import React from 'react';
import type { StorageLocationKey } from '../types';

export interface LineageNodeStat {
  key: StorageLocationKey;
  label: string;
  path: string;
  count: number;
  fields: string[];
  status: 'detected' | 'clean' | 'manual_review';
  erasureCapability: string;
}

export const LineageDiagram: React.FC<{
  customerId: string;
  customerName: string;
  nodes: LineageNodeStat[];
  selectedKey: StorageLocationKey | 'all';
  onSelect: (key: StorageLocationKey) => void;
}> = ({ customerId, customerName, nodes, selectedKey, onSelect }) => {
  const byKey = Object.fromEntries(nodes.map((n) => [n.key, n])) as Record<StorageLocationKey, LineageNodeStat>;
  const leaves: StorageLocationKey[] = ['app_logs', 'access_logs', 'cache', 'analytics', 'exports', 'backups'];
  const totalLeafRecords = leaves.reduce((sum, k) => sum + (byKey[k]?.count ?? 0), 0);

  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--inset)] p-4 lg:p-5 overflow-x-auto">
      <div className="min-w-[820px] relative">
        <svg
          viewBox="0 0 920 364"
          className="w-full h-auto block"
          role="img"
          aria-label={`Data flow diagram for ${customerId}`}
          style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif' }}
        >
          <defs>
            <marker id="flow-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--text-muted)" fillOpacity="0.6" />
            </marker>
          </defs>

          <path d="M 190 194 L 245 194" stroke="var(--text-muted)" strokeWidth="1.4" strokeOpacity="0.55" markerEnd="url(#flow-arrow)" fill="none" />
          <path d="M 425 194 L 480 194" stroke="var(--text-muted)" strokeWidth="1.4" strokeOpacity="0.55" markerEnd="url(#flow-arrow)" fill="none" />

          {leaves.map((k, idx) => {
            const node = byKey[k];
            const targetY = 57 + idx * 54;
            const active = (node?.count ?? 0) > 0;
            const isSelected = selectedKey === k;
            return (
              <path
                key={k}
                d={`M 650 194 C 685 194, 680 ${targetY}, 712 ${targetY}`}
                stroke={isSelected ? 'var(--text)' : active ? 'var(--accent)' : 'var(--border-strong)'}
                strokeOpacity={isSelected ? 0.9 : active ? 0.55 : 0.7}
                strokeWidth={isSelected ? 1.9 : 1.3}
                strokeDasharray={active ? undefined : '4 4'}
                fill="none"
                markerEnd="url(#flow-arrow)"
              />
            );
          })}

          <text x="102" y="16" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontWeight="500">Customer</text>
          <text x="336" y="16" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontWeight="500">Primary database</text>
          <text x="566" y="16" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontWeight="500">Application</text>
          <text x="812" y="16" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontWeight="500">Downstream copies</text>

          {/* Customer node */}
          <g transform="translate(14, 150)">
            <rect width="176" height="88" rx="8" fill="var(--surface)" stroke="var(--border-strong)" strokeWidth="1.1" />
            <text x="16" y="30" fill="var(--text-muted)" fontSize="11.5">{customerId}</text>
            <text x="16" y="51" fill="var(--text)" fontSize="13.5" fontWeight="600">{customerName.slice(0, 20)}</text>
            <text x="16" y="70" fill="var(--text-muted)" fontSize="11">
              Found in {nodes.filter((n) => n.count > 0).length} of 7 stores
            </text>
          </g>

          {/* SQLite node */}
          <g transform="translate(248, 138)" onClick={() => onSelect('sqlite_db')} className="cursor-pointer">
            <rect
              width="177"
              height="112"
              rx="8"
              fill="var(--surface)"
              stroke={selectedKey === 'sqlite_db' ? 'var(--text)' : 'var(--border-strong)'}
              strokeWidth={selectedKey === 'sqlite_db' ? 1.8 : 1.1}
            />
            <circle cx="18" cy="26" r="3.5" fill="var(--accent)" />
            <text x="28" y="30" fill="var(--text)" fontSize="13" fontWeight="600">SQLite database</text>
            <text x="16" y="49" fill="var(--text-muted)" fontSize="11">shop.db</text>
            <text x="16" y="76" fill="var(--text)" fontSize="21" fontWeight="600">
              {byKey.sqlite_db?.count ?? 0}
            </text>
            <text x="44" y="76" fill="var(--text-muted)" fontSize="11.5">records</text>
            <text x="16" y="96" fill="var(--text-muted)" fontSize="10.5">Users, orders, tickets, list</text>
          </g>

          {/* Application hub */}
          <g transform="translate(483, 146)">
            <rect width="167" height="96" rx="8" fill="var(--surface)" stroke="var(--border-strong)" strokeWidth="1.1" />
            <text x="16" y="30" fill="var(--text)" fontSize="13" fontWeight="600">Seed API (app.py)</text>
            <text x="16" y="49" fill="var(--text-muted)" fontSize="11">localhost:8000</text>
            <line x1="16" y1="61" x2="151" y2="61" stroke="var(--border-subtle)" />
            <text x="16" y="79" fill="var(--text-secondary)" fontSize="11">
              {totalLeafRecords} copies downstream
            </text>
          </g>

          {/* Downstream leaves */}
          {leaves.map((k, idx) => {
            const node = byKey[k];
            const y = 34 + idx * 54;
            const hasData = (node?.count ?? 0) > 0;
            const isSelected = selectedKey === k;
            const dotColor =
              node?.status === 'manual_review' && hasData
                ? 'var(--warning-fill)'
                : hasData
                  ? 'var(--accent)'
                  : 'var(--border-strong)';
            return (
              <g key={k} transform={`translate(716, ${y})`} onClick={() => onSelect(k)} className="cursor-pointer">
                <rect
                  width="192"
                  height="46"
                  rx="7"
                  fill="var(--surface)"
                  stroke={isSelected ? 'var(--text)' : 'var(--border-strong)'}
                  strokeWidth={isSelected ? 1.8 : 1}
                />
                <circle cx="14" cy="23" r="3.2" fill={dotColor} />
                <text x="26" y="21" fill="var(--text)" fontSize="12" fontWeight="500">
                  {node?.label ?? k}
                </text>
                <text x="26" y="35" fill="var(--text-muted)" fontSize="10">
                  {node?.path.replace('data/', '').slice(0, 24)}
                </text>
                <text
                  x="178"
                  y="27"
                  textAnchor="end"
                  fill={hasData ? 'var(--text)' : 'var(--text-muted)'}
                  fontSize="12.5"
                  fontWeight="600"
                >
                  {node?.count ?? 0}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="mt-4 pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 text-[11.5px] text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
              Active copy
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--warning-fill)]" />
              Backup (manual review)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--border-strong)]" />
              No records
            </span>
          </div>
          <span>Click any box to inspect details</span>
        </div>
      </div>
    </div>
  );
};
