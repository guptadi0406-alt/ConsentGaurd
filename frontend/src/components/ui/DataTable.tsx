import React from 'react';
import { ChevronLeft, ChevronRight, ArrowDown, ArrowUp } from 'lucide-react';
import { cn } from '../../lib/format';
import { Button } from './Primitives';

export interface Column<T> {
  key: string;
  header: string;
  className?: string;
  headerClassName?: string;
  sortable?: boolean;
  render: (row: T) => React.ReactNode;
}

export function DataTable<T>({
  data,
  columns,
  rowKey,
  onRowClick,
  empty,
  sortKey,
  sortDir,
  onSort,
  pagination,
  dense = false,
}: {
  data: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  empty?: React.ReactNode;
  sortKey?: string;
  sortDir?: 'asc' | 'desc';
  onSort?: (key: string) => void;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
  };
  dense?: boolean;
}) {
  const totalPages = pagination ? Math.max(1, Math.ceil(pagination.total / pagination.pageSize)) : 1;
  const startIdx = pagination ? (pagination.page - 1) * pagination.pageSize + 1 : 1;
  const endIdx = pagination ? Math.min(pagination.total, pagination.page * pagination.pageSize) : data.length;

  return (
    <div className="w-full">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    className={cn(
                      'px-4 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap select-none',
                      col.sortable && 'cursor-pointer hover:text-[var(--text)]',
                      col.headerClassName
                    )}
                    onClick={() => col.sortable && onSort?.(col.key)}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col.header}
                      {col.sortable && isSorted && (
                        sortDir === 'asc'
                          ? <ArrowUp className="w-3 h-3 text-[var(--text)]" />
                          : <ArrowDown className="w-3 h-3 text-[var(--text)]" />
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {data.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="p-0">
                  {empty ?? (
                    <div className="py-10 text-center text-[13px] text-[var(--text-muted)]">
                      No matching records.
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              data.map((row) => (
                <tr
                  key={rowKey(row)}
                  onClick={() => onRowClick?.(row)}
                  className={cn(
                    'transition-colors duration-100',
                    dense ? 'h-10' : 'h-12',
                    onRowClick && 'cursor-pointer hover:bg-[var(--surface-hover)]',
                    !onRowClick && 'hover:bg-[var(--surface-hover)]/60'
                  )}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        'px-4 text-[13px] text-[var(--text-secondary)] align-middle',
                        dense ? 'py-2' : 'py-2.5',
                        col.className
                      )}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pagination && pagination.total > 0 && (
        <div className="flex items-center justify-between gap-4 px-4 py-2.5 border-t border-[var(--border)] text-[12px] text-[var(--text-muted)]">
          <span className="tabular-nums">
            {startIdx}–{endIdx} of {pagination.total}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="xs"
              disabled={pagination.page <= 1}
              onClick={() => pagination.onPageChange(pagination.page - 1)}
              icon={<ChevronLeft className="w-3.5 h-3.5" />}
            >
              Prev
            </Button>
            <span className="px-2 tabular-nums text-[var(--text-secondary)]">
              {pagination.page} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="xs"
              disabled={pagination.page >= totalPages}
              onClick={() => pagination.onPageChange(pagination.page + 1)}
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
