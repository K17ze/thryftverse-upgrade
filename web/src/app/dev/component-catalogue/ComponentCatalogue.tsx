'use client';

/**
 * ComponentCatalogue — every ui/ primitive in every meaningful state, laid
 * out as fixed specimen sheets. The component-tier visual gate captures one
 * ?section= per declared surface; with no section the sheets stack for a
 * human browsing /dev/component-catalogue in fixture mode.
 *
 * Determinism is a hard requirement: every prop below is a literal, no
 * Date/Math.random/live data. Controlled components get fixed values and
 * no-op handlers — the gate shoots the rendered state, not interactions.
 */

import type { ReactNode } from 'react';
import {
  CATALOGUE_SECTIONS,
  type CatalogueSectionId,
} from './sections';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { IconButton } from '@/components/ui/IconButton';
import { Notice } from '@/components/ui/Notice';
import { RangeSlider } from '@/components/ui/RangeSlider';
import { Section } from '@/components/ui/Section';
import { SegmentedControl } from '@/components/ui/SegmentedControl';

const noop = () => {};

/** Specimen label — the meta type under each state cluster. */
function Label({ children }: { children: ReactNode }) {
  return <p className="text-meta text-text-muted">{children}</p>;
}

/** One named state cluster: caption + a row of specimens. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

/** Sheet wrapper — keeps every section's margins identical so baselines
 *  differ only where the primitive differs. */
function Sheet({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex w-full flex-col gap-6 px-8 py-8">
      <h1 className="text-body-emphasis font-semibold text-text-primary">{title}</h1>
      {children}
    </div>
  );
}

/* ── Button ──────────────────────────────────────────────────────────── */

const BUTTON_VARIANTS = ['primary', 'secondary', 'quiet', 'outline', 'danger'] as const;
const BUTTON_SIZES = ['sm', 'md', 'lg'] as const;

function ButtonSheet() {
  return (
    <Sheet title="Button">
      {BUTTON_VARIANTS.map((variant) => (
        <Row key={variant} label={`variant=${variant} · sm / md / lg`}>
          {BUTTON_SIZES.map((size) => (
            <Button key={size} variant={variant} size={size}>
              {variant} {size}
            </Button>
          ))}
          <Button variant={variant} disabled>
            disabled
          </Button>
        </Row>
      ))}
      <Row label="icon + iconFilled · fullWidth">
        <Button icon="heart">Save</Button>
        <Button variant="secondary" icon="heart" iconFilled>
          Saved
        </Button>
        <Button variant="outline" icon="share" size="sm">
          Share
        </Button>
      </Row>
      <Row label="fullWidth">
        <div className="w-96">
          <Button fullWidth icon="bag">
            Buy now
          </Button>
        </div>
      </Row>
    </Sheet>
  );
}

/* ── IconButton ──────────────────────────────────────────────────────── */

function IconButtonSheet() {
  return (
    <Sheet title="IconButton">
      <Row label="canvas: default · contained · quiet · danger · elevated">
        <IconButton name="heart" aria-label="Save" />
        <IconButton name="heart" contained aria-label="Save" />
        <IconButton name="close" quiet aria-label="Dismiss" />
        <IconButton name="trash" danger aria-label="Delete" />
        <IconButton name="share" elevated aria-label="Share" />
      </Row>
      <Row label="filled glyph · size 18 · disabled · href">
        <IconButton name="heart" filled aria-label="Saved" />
        <IconButton name="star" size={18} aria-label="Rate" />
        <IconButton name="heart" disabled aria-label="Save" />
        <IconButton name="back" href="/browse" aria-label="Back" />
      </Row>
      <div className="flex flex-col gap-2">
        <Label>on media: onMedia · onMediaFilled · onMediaQuiet (scrim-ink stage)</Label>
        <div className="flex w-fit items-center gap-3 rounded-md bg-scrim-ink px-4 py-4">
          <IconButton name="heart" onMedia aria-label="Save" />
          <IconButton name="share" onMediaFilled aria-label="Share" />
          <IconButton name="close" onMediaQuiet aria-label="Dismiss" />
        </div>
      </div>
      <Row label="iconClassName tints: rating-star · commerce-trust · danger-text">
        <IconButton name="star" filled iconClassName="text-rating-star" aria-label="Rated" />
        <IconButton name="shieldCheck" iconClassName="text-commerce-trust" aria-label="Verified" />
        <IconButton name="warning" iconClassName="text-danger-text" aria-label="Warning" />
      </Row>
    </Sheet>
  );
}

/* ── Chip ────────────────────────────────────────────────────────────── */

function ChipSheet() {
  return (
    <Sheet title="Chip">
      <Row label="toggle: rest · selected · with icon · selected+icon">
        <Chip>Denim</Chip>
        <Chip selected>Denim</Chip>
        <Chip icon="pricetag">Under £50</Chip>
        <Chip icon="pricetag" selected>
          Under £50
        </Chip>
      </Row>
      <Row label="removable token: rest · selected · navigation href · disabled">
        <Chip onRemove={noop} removeLabel="Remove size M">
          Size M
        </Chip>
        <Chip selected onRemove={noop} removeLabel="Remove brand Levi's">
          Levi&apos;s
        </Chip>
        <Chip href="/browse">All denim</Chip>
        <Chip disabled>Sold out</Chip>
      </Row>
    </Sheet>
  );
}

/* ── SegmentedControl ────────────────────────────────────────────────── */

function SegmentedSheet() {
  return (
    <Sheet title="SegmentedControl">
      <Row label="two options, first selected">
        <SegmentedControl
          options={[
            { value: 'foryou', label: 'For You' },
            { value: 'following', label: 'Following' },
          ]}
          value="foryou"
          onChange={noop}
        />
      </Row>
      <Row label="three options with counts, middle selected">
        <SegmentedControl
          options={[
            { value: 'all', label: 'All', count: 128 },
            { value: 'bids', label: 'Bids', count: 4 },
            { value: 'won', label: 'Won', count: 0 },
          ]}
          value="bids"
          onChange={noop}
        />
      </Row>
    </Sheet>
  );
}

/* ── Notice ──────────────────────────────────────────────────────────── */

const NOTICE_TONES = ['info', 'success', 'warning', 'danger', 'neutral'] as const;

function NoticeSheet() {
  return (
    <Sheet title="Notice">
      {NOTICE_TONES.map((tone) => (
        <div key={tone} className="flex flex-col gap-2">
          <Label>{`tone=${tone} · card edge + icon`}</Label>
          <Notice tone={tone} icon="info" className="max-w-xl">
            {tone === 'danger'
              ? 'Payment failed — update your card to keep the order.'
              : `This is the ${tone} notice tone.`}
          </Notice>
        </div>
      ))}
      <div className="flex flex-col gap-2">
        <Label>edge=band · with quiet action</Label>
        <Notice tone="warning" edge="band" icon="warning" className="max-w-xl">
          You&apos;re offline — bids will send when you reconnect.
        </Notice>
        <Notice
          tone="info"
          icon="info"
          className="max-w-xl"
          action={
            <button type="button" className="pressable font-semibold underline">
              Review
            </button>
          }
        >
          A verification check needs your response.
        </Notice>
      </div>
    </Sheet>
  );
}

/* ── Section ─────────────────────────────────────────────────────────── */

function SectionSheet() {
  return (
    <Sheet title="Section">
      <div className="flex flex-col">
        <Section title="Fresh drops" bordered={false} href="/browse">
          <div className="flex gap-2">
            <Chip>Denim jackets</Chip>
            <Chip>Leather boots</Chip>
          </div>
        </Section>
        <Section title="Saved searches" action={{ label: 'Manage', onClick: noop }}>
          <div className="flex gap-2">
            <Chip onRemove={noop} removeLabel="Remove saved search">
              vintage levi&apos;s
            </Chip>
          </div>
        </Section>
        <Section title="Recently viewed">
          <p className="text-body text-text-secondary">
            Free content slot — the section owns the hairline and heading only.
          </p>
        </Section>
      </div>
    </Sheet>
  );
}

/* ── DataTable ───────────────────────────────────────────────────────── */

interface SpecimenRow {
  item: string;
  price: string;
  bids: number;
  status: string;
}

const TABLE_ROWS: SpecimenRow[] = [
  { item: 'Levi’s 501 jeans', price: '£42.00', bids: 3, status: 'Leading' },
  { item: 'Barbour wax jacket', price: '£118.50', bids: 7, status: 'Outbid' },
  { item: 'Nike Air Max 95', price: '£65.00', bids: 1, status: 'Won' },
];

const TABLE_COLUMNS: readonly DataTableColumn<SpecimenRow>[] = [
  {
    id: 'item',
    header: 'Item',
    rowHeader: true,
    className: 'max-w-0 w-1/2',
    cell: (row) => <span className="line-clamp-1">{row.item}</span>,
  },
  {
    id: 'price',
    header: 'Price',
    numeric: true,
    sortable: true,
    cell: (row) => row.price,
  },
  {
    id: 'bids',
    header: 'Bids',
    numeric: true,
    sortable: true,
    hideBelow: 'sm',
    cell: (row) => row.bids,
  },
  {
    id: 'status',
    header: 'Status',
    cell: (row) => <span className="text-text-secondary">{row.status}</span>,
  },
];

function DataTableSheet() {
  return (
    <Sheet title="DataTable">
      <div className="flex flex-col gap-2">
        <Label>populated · sort=price desc · numeric columns · row-header</Label>
        <DataTable
          ariaLabel="Watched items"
          columns={TABLE_COLUMNS}
          rows={TABLE_ROWS}
          rowKey={(row) => row.item}
          sort={{ key: 'price', direction: 'desc' }}
          onSortChange={noop}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label>isLoading — skeleton rows mirror column geometry</Label>
        <DataTable
          ariaLabel="Watched items loading"
          columns={TABLE_COLUMNS}
          rows={TABLE_ROWS}
          rowKey={(row) => row.item}
          isLoading
          skeletonRowCount={3}
        />
      </div>
    </Sheet>
  );
}

/* ── RangeSlider ─────────────────────────────────────────────────────── */

const HISTOGRAM = [
  { start: 0, end: 25, count: 42 },
  { start: 25, end: 50, count: 88 },
  { start: 50, end: 75, count: 61 },
  { start: 75, end: 100, count: 120 },
  { start: 100, end: 150, count: 74 },
  { start: 150, end: 200, count: 30 },
  { start: 200, end: 300, count: 12 },
  { start: 300, end: 400, count: 4 },
];

const gbp = (v: number) => `£${v}`;

function RangeSliderSheet() {
  return (
    <Sheet title="RangeSlider">
      <Row label="spread thumbs 40–260">
        <div className="w-96">
          <RangeSlider
            min={0}
            max={400}
            step={5}
            valueMin={40}
            valueMax={260}
            minThumbLabel="Minimum price"
            maxThumbLabel="Maximum price"
            formatValue={gbp}
            onChange={noop}
            onCommit={noop}
          />
        </div>
      </Row>
      <Row label="with price-distribution histogram">
        <div className="w-96">
          <RangeSlider
            min={0}
            max={400}
            step={5}
            valueMin={50}
            valueMax={200}
            minThumbLabel="Minimum price"
            maxThumbLabel="Maximum price"
            formatValue={gbp}
            histogram={HISTOGRAM}
            onChange={noop}
            onCommit={noop}
          />
        </div>
      </Row>
      <Row label="coincident thumbs · disabled">
        <div className="w-64">
          <RangeSlider
            min={0}
            max={400}
            valueMin={200}
            valueMax={200}
            minThumbLabel="Minimum price"
            maxThumbLabel="Maximum price"
            onChange={noop}
          />
        </div>
        <div className="w-64">
          <RangeSlider
            min={0}
            max={400}
            valueMin={80}
            valueMax={320}
            minThumbLabel="Minimum price"
            maxThumbLabel="Maximum price"
            disabled
            onChange={noop}
          />
        </div>
      </Row>
    </Sheet>
  );
}

const SHEETS: Record<CatalogueSectionId, () => ReactNode> = {
  button: ButtonSheet,
  'icon-button': IconButtonSheet,
  chip: ChipSheet,
  segmented: SegmentedSheet,
  notice: NoticeSheet,
  section: SectionSheet,
  'data-table': DataTableSheet,
  'range-slider': RangeSliderSheet,
};

export function ComponentCatalogue({ only }: { only: CatalogueSectionId | null }) {
  if (only) {
    const SheetView = SHEETS[only];
    return <SheetView />;
  }
  return (
    <div className="flex flex-col divide-y divide-border-subtle">
      {CATALOGUE_SECTIONS.map((id) => {
        const SheetView = SHEETS[id];
        return <SheetView key={id} />;
      })}
    </div>
  );
}
