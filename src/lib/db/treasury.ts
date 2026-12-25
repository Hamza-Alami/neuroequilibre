import { getSupabase } from '@/lib/supabase/client';
import type {
  CashTransfer,
  CashTransferEvent,
  TreasuryAccount,
  TreasuryBalances,
  TreasuryMovement,
  TreasuryMovementKind,
} from '@/lib/types';
import { unwrap } from './errors';

export const TREASURY_ACCOUNTS: Record<TreasuryAccount, string> = {
  caisse: 'Caisse espèces',
  carte: 'Carte bancaire',
  application: 'Application bancaire',
  autres: 'Autres (chèques, divers)',
};

export const TREASURY_ACCOUNT_LIST = (Object.keys(TREASURY_ACCOUNTS) as TreasuryAccount[]).map((value) => ({
  value,
  label: TREASURY_ACCOUNTS[value],
}));

export const MOVEMENT_KINDS: Record<TreasuryMovementKind, string> = {
  payment: 'Règlement client',
  charge: 'Charge',
  transfer: 'Transfert',
};

function num(v: unknown) {
  return v === null || v === undefined ? 0 : Number(v);
}

function toTransfer(row: Record<string, unknown>): CashTransfer {
  return { ...(row as unknown as CashTransfer), amount: num(row.amount) };
}

function toMovement(row: Record<string, unknown>): TreasuryMovement {
  return {
    ...(row as unknown as TreasuryMovement),
    amount_in: num(row.amount_in),
    amount_out: num(row.amount_out),
  };
}

export async function getTreasuryBalances(): Promise<TreasuryBalances> {
  const res = await getSupabase().rpc('treasury_balances');
  const rows = unwrap(res, 'treasury') as Record<string, unknown>[];
  const first = rows[0] ?? {};
  const by_account = {
    caisse: 0,
    carte: 0,
    application: 0,
    autres: 0,
  } as Record<TreasuryAccount, number>;
  for (const row of rows) {
    const account = row.account as TreasuryAccount;
    if (account in by_account) by_account[account] = num(row.balance);
  }
  return {
    cash_balance: num(first.cash_balance),
    bank_balance: num(first.bank_balance),
    other_balance: num(first.other_balance),
    total_balance: num(first.total_balance),
    by_account,
  };
}

export async function listCashTransfers(): Promise<CashTransfer[]> {
  const res = await getSupabase()
    .from('cash_transfers')
    .select('*')
    .order('transferred_on', { ascending: false })
    .order('created_at', { ascending: false });
  if (res.error && (res.error.code === 'PGRST205' || res.error.code === '42P01')) return [];
  return (unwrap(res, 'treasury') as Record<string, unknown>[]).map(toTransfer);
}

export async function listCashTransferEvents(transferId: string): Promise<CashTransferEvent[]> {
  const res = await getSupabase()
    .from('cash_transfer_events')
    .select('*')
    .eq('transfer_id', transferId)
    .order('occurred_at', { ascending: false });
  if (res.error && (res.error.code === 'PGRST205' || res.error.code === '42P01')) return [];
  return unwrap(res, 'treasury') as CashTransferEvent[];
}

export async function listTreasuryMovements(params: {
  from?: string;
  to?: string;
  account?: TreasuryAccount | 'all';
  kind?: TreasuryMovementKind | 'all';
}): Promise<TreasuryMovement[]> {
  let q = getSupabase().from('treasury_movements').select('*').order('moved_on', { ascending: false });
  if (params.from) q = q.gte('moved_on', params.from);
  if (params.to) q = q.lte('moved_on', params.to);
  if (params.account && params.account !== 'all') q = q.eq('account', params.account);
  if (params.kind && params.kind !== 'all') q = q.eq('kind', params.kind);
  const res = await q;
  if (res.error && (res.error.code === 'PGRST205' || res.error.code === '42P01')) return [];
  return (unwrap(res, 'treasury') as Record<string, unknown>[]).map(toMovement);
}

export async function createCashTransfer(input: {
  transferredOn: string;
  fromAccount: TreasuryAccount;
  toAccount: TreasuryAccount;
  amount: number;
  reference: string;
  comment: string;
  documentPath?: string | null;
  documentName?: string | null;
  requestId: string;
}) {
  const res = await getSupabase().rpc('create_cash_transfer', {
    p_transferred_on: input.transferredOn,
    p_from_account: input.fromAccount,
    p_to_account: input.toAccount,
    p_amount: input.amount,
    p_reference: input.reference.trim() || null,
    p_comment: input.comment.trim() || null,
    p_document_path: input.documentPath ?? null,
    p_document_name: input.documentName ?? null,
    p_request_id: input.requestId,
  });
  return unwrap(res, 'treasury') as string;
}

export async function updateCashTransfer(input: {
  id: string;
  transferredOn: string;
  fromAccount: TreasuryAccount;
  toAccount: TreasuryAccount;
  amount: number;
  reference: string;
  comment: string;
  documentPath?: string | null;
  documentName?: string | null;
}) {
  const res = await getSupabase().rpc('update_cash_transfer', {
    p_id: input.id,
    p_transferred_on: input.transferredOn,
    p_from_account: input.fromAccount,
    p_to_account: input.toAccount,
    p_amount: input.amount,
    p_reference: input.reference.trim() || null,
    p_comment: input.comment.trim() || null,
    p_document_path: input.documentPath ?? null,
    p_document_name: input.documentName ?? null,
  });
  return unwrap(res, 'treasury') as string;
}

export async function cancelCashTransfer(id: string, reason: string) {
  const res = await getSupabase().rpc('cancel_cash_transfer', {
    p_id: id,
    p_reason: reason,
  });
  return unwrap(res, 'treasury') as string;
}

export async function uploadTransferDocument(file: File, transferKey: string) {
  const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')) : '';
  const path = `${transferKey}/${crypto.randomUUID()}${ext}`;
  const res = await getSupabase().storage.from('cash-transfer-docs').upload(path, file, {
    upsert: false,
    contentType: file.type || undefined,
  });
  if (res.error) throw res.error;
  return { path, name: file.name };
}

export async function downloadTransferDocument(path: string) {
  const res = await getSupabase().storage.from('cash-transfer-docs').createSignedUrl(path, 60);
  if (res.error) throw res.error;
  return res.data.signedUrl;
}
