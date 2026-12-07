import { useMemo, type ReactNode } from 'react'
import type { CustomerInvoiceDto } from '../../services/invoiceService'
import { formatRupiah } from '../../utils/formatters'
import {
  INVOICE_GROUP_PAGE_SIZE,
  buildInvoiceYearMonthDayHierarchy,
  paginateSlice,
  type InvoiceDayGroup,
  type InvoiceMainCategory,
  type InvoiceMonthGroup,
  type InvoiceTimeViewMode,
} from '../../utils/invoiceGrouping'

interface PaginationControlsProps {
  page: number
  totalPages: number
  totalItems: number
  startNumber: number
  endNumber: number
  itemNoun?: string
  testIdPrefix: string
  onPageChange: (nextPage: number) => void
}

function GroupPaginationBar({
  page,
  totalPages,
  totalItems,
  startNumber,
  endNumber,
  itemNoun = 'tagihan',
  testIdPrefix,
  onPageChange,
}: PaginationControlsProps) {
  const pageNumbers = useMemo(() => {
    const nums: number[] = []
    const start = Math.max(1, page - 1)
    const end = Math.min(totalPages, page + 1)
    if (start > 1) nums.push(1)
    for (let p = start; p <= end; p += 1) {
      if (!nums.includes(p)) nums.push(p)
    }
    if (end < totalPages && !nums.includes(totalPages)) {
      nums.push(totalPages)
    }
    return nums
  }, [page, totalPages])

  if (totalItems <= INVOICE_GROUP_PAGE_SIZE && totalPages <= 1) {
    return null
  }

  return (
    <div
      data-testid={`${testIdPrefix}-pagination`}
      className="mt-2.5 flex flex-col gap-2 rounded-[12px] border border-[#CBE7F6] bg-[#EFF8FD] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-[11.5px] font-bold text-[#355E78] tabular-nums">
        Menampilkan {startNumber}–{endNumber} dari {totalItems} {itemNoun} (Hal {page}/{totalPages})
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          data-testid={`${testIdPrefix}-prev-btn`}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[10px] border border-[#CBE7F6] bg-white px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D9F0FB] disabled:cursor-not-allowed disabled:opacity-45"
        >
          &larr; Sebelumnya
        </button>

        {pageNumbers.map((num, idx) => {
          const prevNum = idx > 0 ? pageNumbers[idx - 1] : null
          const showGap = prevNum !== null && num - prevNum > 1
          return (
            <span key={num} className="inline-flex items-center gap-1.5">
              {showGap && <span className="px-1 text-[11px] font-bold text-[#5B7A8C]">&hellip;</span>}
              <button
                type="button"
                aria-current={num === page ? 'page' : undefined}
                onClick={() => onPageChange(num)}
                className={`anim-bounce-btn inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] border px-2.5 text-[12px] font-extrabold tabular-nums ${
                  num === page
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[#CBE7F6] bg-white text-[#063A5E] hover:bg-[#D9F0FB]'
                }`}
              >
                {num}
              </button>
            </span>
          )
        })}

        <button
          type="button"
          disabled={page >= totalPages}
          data-testid={`${testIdPrefix}-next-btn`}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[10px] border border-[#CBE7F6] bg-white px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D9F0FB] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Berikutnya &rarr;
        </button>
      </div>
    </div>
  )
}

interface GroupedInvoiceListSectionProps {
  category: InvoiceMainCategory
  title: string
  subtitle: string
  items: CustomerInvoiceDto[]
  timeViewMode: InvoiceTimeViewMode
  sectionOpen: boolean
  onToggleSection: () => void
  openGroups: Record<string, boolean>
  onToggleGroup: (groupKey: string) => void
  groupPages: Record<string, number>
  onChangeGroupPage: (groupKey: string, nextPage: number) => void
  renderInvoiceRow: (inv: CustomerInvoiceDto, showDateCaption?: boolean) => ReactNode
}

export function GroupedInvoiceListSection({
  category,
  title,
  subtitle,
  items,
  timeViewMode,
  sectionOpen,
  onToggleSection,
  openGroups,
  onToggleGroup,
  groupPages,
  onChangeGroupPage,
  renderInvoiceRow,
}: GroupedInvoiceListSectionProps) {
  const yearGroups = useMemo(() => buildInvoiceYearMonthDayHierarchy(items), [items])

  const allMonths = useMemo<InvoiceMonthGroup[]>(
    () => yearGroups.flatMap((y) => y.months),
    [yearGroups],
  )
  const allDays = useMemo<InvoiceDayGroup[]>(
    () => allMonths.flatMap((m) => m.days),
    [allMonths],
  )

  const sectionTotalAmount = useMemo(
    () => items.reduce((acc, inv) => acc + (Number(inv.total_amount) || 0), 0),
    [items],
  )
  const sectionUnpaidCount = useMemo(
    () =>
      items.filter((inv) => inv.status !== 'paid' && Number(inv.remaining_amount) > 0).length,
    [items],
  )

  function renderPaginatedInvoices(
    bucketItems: CustomerInvoiceDto[],
    pageKey: string,
    showDateCaption = false,
  ) {
    const paged = paginateSlice(bucketItems, groupPages[pageKey] || 1, INVOICE_GROUP_PAGE_SIZE)
    return (
      <div className="bg-white p-2 pb-3">
        <div className="anim-stagger-group divide-y divide-[#EAF4FA]">
          {paged.slice.map((inv) => renderInvoiceRow(inv, showDateCaption))}
        </div>
        <GroupPaginationBar
          page={paged.page}
          totalPages={paged.totalPages}
          totalItems={paged.totalItems}
          startNumber={paged.startNumber}
          endNumber={paged.endNumber}
          testIdPrefix={`inv-group-${pageKey.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
          onPageChange={(nextPage) => onChangeGroupPage(pageKey, nextPage)}
        />
      </div>
    )
  }

  function renderDayAccordionCard(
    dayGroup: InvoiceDayGroup,
    keyPrefix: string,
    showMonthHeader = false,
    prevMonthKey: string | null = null,
  ) {
    const groupKey = `${keyPrefix}:date:${dayGroup.dateKey}`
    const isOpen = Boolean(openGroups[groupKey])
    return (
      <div key={groupKey} className="space-y-1.5">
        {showMonthHeader && dayGroup.monthKey !== prevMonthKey && (
          <div className="px-1 pt-1">
            <span className="inline-flex items-center rounded-full bg-[#D9F0FB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#063A5E]">
              {dayGroup.monthLabel}
            </span>
          </div>
        )}
        <div className="pond-card overflow-hidden border-[#D6EBF7]">
          <button
            type="button"
            aria-expanded={isOpen}
            data-testid={`invoice-day-group-${category}-${dayGroup.dateKey}`}
            onClick={() => onToggleGroup(groupKey)}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 bg-[#EFF8FD] px-3.5 py-2.5 text-left transition hover:bg-[#D9F0FB]/60"
          >
            <div className="min-w-0">
              <p className="truncate text-[13px] font-extrabold text-[#063A5E]">
                {dayGroup.label}
              </p>
              <p className="text-[11px] font-semibold text-[#5B7A8C]">
                {dayGroup.items.length} Tagihan &bull; Total {formatRupiah(dayGroup.totalAmount)}
                {dayGroup.unpaidCount > 0 ? ` • ${dayGroup.unpaidCount} belum lunas` : ''}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#0A6EBD]">
              {isOpen ? 'Tutup ▲' : 'Lihat ▼'}
            </span>
          </button>

          {isOpen && renderPaginatedInvoices(dayGroup.items, groupKey, false)}
        </div>
      </div>
    )
  }

  function renderMonthAccordionCard(
    monthGroup: InvoiceMonthGroup,
    keyPrefix: string,
    nestedDaysMode: boolean,
    showYearHeader = false,
    prevYearKey: string | null = null,
  ) {
    const groupKey = `${keyPrefix}:month:${monthGroup.monthKey}`
    const isOpen = Boolean(openGroups[groupKey])
    return (
      <div key={groupKey} className="space-y-1.5">
        {showYearHeader && monthGroup.yearKey !== prevYearKey && (
          <div className="px-1 pt-1">
            <span className="inline-flex items-center rounded-full bg-[#063A5E] px-2.5 py-0.5 text-[11px] font-extrabold text-white">
              Tahun {monthGroup.yearKey}
            </span>
          </div>
        )}
        <div className="pond-card overflow-hidden border-[#CBE7F6]">
          <button
            type="button"
            aria-expanded={isOpen}
            data-testid={`invoice-month-group-${category}-${monthGroup.monthKey}`}
            onClick={() => onToggleGroup(groupKey)}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 bg-[#E6F4FB] px-3.5 py-2.5 text-left transition hover:bg-[#D9F0FB]"
          >
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-extrabold text-[#063A5E]">
                {monthGroup.label}
              </p>
              <p className="text-[11px] font-semibold text-[#355E78]">
                {monthGroup.items.length} Tagihan ({monthGroup.days.length} tanggal) &bull; Total{' '}
                {formatRupiah(monthGroup.totalAmount)}
                {monthGroup.unpaidCount > 0 ? ` • ${monthGroup.unpaidCount} belum lunas` : ''}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#0A6EBD]">
              {isOpen ? 'Tutup ▲' : 'Lihat ▼'}
            </span>
          </button>

          {isOpen &&
            (nestedDaysMode ? (
              <div className="space-y-2 bg-white p-2.5">
                {(() => {
                  const dayBucketKey = `${groupKey}:days-list`
                  const pagedDays = paginateSlice(
                    monthGroup.days,
                    groupPages[dayBucketKey] || 1,
                    INVOICE_GROUP_PAGE_SIZE,
                  )
                  return (
                    <>
                      {pagedDays.slice.map((dayGroup) =>
                        renderDayAccordionCard(dayGroup, `${category}:ym-${monthGroup.monthKey}`, false, null),
                      )}
                      <GroupPaginationBar
                        page={pagedDays.page}
                        totalPages={pagedDays.totalPages}
                        totalItems={pagedDays.totalItems}
                        startNumber={pagedDays.startNumber}
                        endNumber={pagedDays.endNumber}
                        itemNoun="tanggal"
                        testIdPrefix={`inv-ym-days-${category}-${monthGroup.monthKey}`}
                        onPageChange={(nextPage) => onChangeGroupPage(dayBucketKey, nextPage)}
                      />
                    </>
                  )
                })()}
              </div>
            ) : (
              renderPaginatedInvoices(monthGroup.items, groupKey, true)
            ))}
        </div>
      </div>
    )
  }

  const bucketPageKey = `${category}:outer:${timeViewMode}`

  return (
    <section
      data-testid={`invoice-section-${category}`}
      aria-label={title}
      className="pond-card overflow-hidden border-[#0A6EBD]/30"
    >
      <button
        type="button"
        aria-expanded={sectionOpen}
        data-testid={`invoice-section-toggle-${category}`}
        onClick={onToggleSection}
        className="flex min-h-[52px] w-full items-center justify-between gap-2.5 bg-[#063A5E] px-3.5 py-3 text-left text-white transition hover:bg-[#0A6EBD]"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[14.5px] font-extrabold leading-tight text-white">{title}</h2>
            <span className="rounded-full bg-[#2EC5E6] px-2.5 py-0.5 text-[11px] font-extrabold text-[#063A5E] tabular-nums">
              {items.length} Tagihan
            </span>
          </div>
          <p className="mt-0.5 text-[11.5px] font-medium text-[#D9F0FB]">
            {subtitle} &bull; Total {formatRupiah(sectionTotalAmount)}
            {sectionUnpaidCount > 0 ? ` • ${sectionUnpaidCount} belum lunas` : ''}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-[11.5px] font-extrabold text-white">
          {sectionOpen ? 'Tutup ▲' : 'Buka ▼'}
        </span>
      </button>

      {sectionOpen && (
        <div className="space-y-2.5 bg-[#F4FAFE] p-2.5 sm:p-3">
          {items.length === 0 ? (
            <div className="rounded-[12px] border border-[#D6EBF7] bg-white p-4 text-center text-[12.5px] font-semibold text-[#5B7A8C]">
              Belum ada data pada kelompok {title}.
            </div>
          ) : timeViewMode === 'date' ? (
            (() => {
              const pagedDays = paginateSlice(
                allDays,
                groupPages[bucketPageKey] || 1,
                INVOICE_GROUP_PAGE_SIZE,
              )
              return (
                <>
                  {pagedDays.slice.map((dayGroup, idx) => {
                    const prevMonthKey = idx > 0 ? pagedDays.slice[idx - 1].monthKey : null
                    return renderDayAccordionCard(dayGroup, `${category}:by-date`, true, prevMonthKey)
                  })}
                  <GroupPaginationBar
                    page={pagedDays.page}
                    totalPages={pagedDays.totalPages}
                    totalItems={pagedDays.totalItems}
                    startNumber={pagedDays.startNumber}
                    endNumber={pagedDays.endNumber}
                    itemNoun="tanggal"
                    testIdPrefix={`inv-days-list-${category}`}
                    onPageChange={(nextPage) => onChangeGroupPage(bucketPageKey, nextPage)}
                  />
                </>
              )
            })()
          ) : timeViewMode === 'month' ? (
            (() => {
              const pagedMonths = paginateSlice(
                allMonths,
                groupPages[bucketPageKey] || 1,
                INVOICE_GROUP_PAGE_SIZE,
              )
              return (
                <>
                  {pagedMonths.slice.map((monthGroup, idx) => {
                    const prevYearKey = idx > 0 ? pagedMonths.slice[idx - 1].yearKey : null
                    return renderMonthAccordionCard(
                      monthGroup,
                      `${category}:by-month`,
                      false,
                      true,
                      prevYearKey,
                    )
                  })}
                  <GroupPaginationBar
                    page={pagedMonths.page}
                    totalPages={pagedMonths.totalPages}
                    totalItems={pagedMonths.totalItems}
                    startNumber={pagedMonths.startNumber}
                    endNumber={pagedMonths.endNumber}
                    itemNoun="bulan"
                    testIdPrefix={`inv-months-list-${category}`}
                    onPageChange={(nextPage) => onChangeGroupPage(bucketPageKey, nextPage)}
                  />
                </>
              )
            })()
          ) : (
            (() => {
              const pagedYears = paginateSlice(
                yearGroups,
                groupPages[bucketPageKey] || 1,
                INVOICE_GROUP_PAGE_SIZE,
              )
              return (
                <>
                  {pagedYears.slice.map((yearGroup) => {
                    const yearKey = `${category}:by-year:year:${yearGroup.yearKey}`
                    const yearOpen = Boolean(openGroups[yearKey])
                    return (
                      <div key={yearKey} className="pond-card overflow-hidden border-[#BFE0F5]">
                        <button
                          type="button"
                          aria-expanded={yearOpen}
                          data-testid={`invoice-year-group-${category}-${yearGroup.yearKey}`}
                          onClick={() => onToggleGroup(yearKey)}
                          className="flex min-h-[48px] w-full items-center justify-between gap-2 bg-[#D9F0FB] px-3.5 py-2.5 text-left transition hover:bg-[#CBE7F6]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[14px] font-extrabold text-[#063A5E]">
                              {yearGroup.label}
                            </p>
                            <p className="text-[11px] font-semibold text-[#355E78]">
                              {yearGroup.items.length} Tagihan ({yearGroup.months.length} bulan) &bull; Total{' '}
                              {formatRupiah(yearGroup.totalAmount)}
                              {yearGroup.unpaidCount > 0 ? ` • ${yearGroup.unpaidCount} belum lunas` : ''}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#0A6EBD]">
                            {yearOpen ? 'Tutup ▲' : 'Lihat ▼'}
                          </span>
                        </button>

                        {yearOpen && (
                          <div className="space-y-2 bg-white p-2.5">
                            {(() => {
                              const monthsBucketKey = `${yearKey}:months-list`
                              const pagedMonths = paginateSlice(
                                yearGroup.months,
                                groupPages[monthsBucketKey] || 1,
                                INVOICE_GROUP_PAGE_SIZE,
                              )
                              return (
                                <>
                                  {pagedMonths.slice.map((monthGroup) =>
                                    renderMonthAccordionCard(
                                      monthGroup,
                                      `${category}:by-year`,
                                      true,
                                      false,
                                      null,
                                    ),
                                  )}
                                  <GroupPaginationBar
                                    page={pagedMonths.page}
                                    totalPages={pagedMonths.totalPages}
                                    totalItems={pagedMonths.totalItems}
                                    startNumber={pagedMonths.startNumber}
                                    endNumber={pagedMonths.endNumber}
                                    itemNoun="bulan"
                                    testIdPrefix={`inv-yr-months-${category}-${yearGroup.yearKey}`}
                                    onPageChange={(nextPage) =>
                                      onChangeGroupPage(monthsBucketKey, nextPage)
                                    }
                                  />
                                </>
                              )
                            })()}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  <GroupPaginationBar
                    page={pagedYears.page}
                    totalPages={pagedYears.totalPages}
                    totalItems={pagedYears.totalItems}
                    startNumber={pagedYears.startNumber}
                    endNumber={pagedYears.endNumber}
                    itemNoun="tahun"
                    testIdPrefix={`inv-years-list-${category}`}
                    onPageChange={(nextPage) => onChangeGroupPage(bucketPageKey, nextPage)}
                  />
                </>
              )
            })()
          )}
        </div>
      )}
    </section>
  )
}
