import { MAX_AMOUNT, type Item, type Snapshot } from "./domain";
import { familyBook, needsReview } from "./family-book";

const normalize = (label: string) =>
  label.toLowerCase().replace(/[.()]/g, " ").trim().replace(/\s+/g, " ");
const zakatLabels = new Set(["zakat", "pot zakat", "potongan zakat"]);
const tppLabels = new Set([
  "tpp",
  "tunjangan tpp",
  "tpp tunjangan",
  "tambahan penghasilan pegawai",
  "tambahan penghasilan pegawai tpp",
]);

export type BudgetSuggestion =
  | { kind: "zakat"; item: Item; value: number; base: number; source: Item }
  | { kind: "remaining"; item: Item; value: number };

export function budgetSuggestions(snapshot: Snapshot): BudgetSuggestion[] {
  const items = snapshot.items.filter((item) => !item.deleted_at);
  const income = items.filter((item) => item.kind === "income");
  const allocations = items.filter((item) => item.kind !== "income");
  const suggestions: BudgetSuggestion[] = [];
  for (const item of allocations) {
    if (!zakatLabels.has(normalize(item.label)) || needsReview(item)) continue;
    if (
      allocations.filter(
        (candidate) =>
          candidate.owner_id === item.owner_id &&
          zakatLabels.has(normalize(candidate.label)),
      ).length !== 1
    )
      continue;
    const ownIncome = income.filter(
      (source) => source.owner_id === item.owner_id,
    );
    const explicit = ownIncome.filter((source) =>
      tppLabels.has(normalize(source.label)),
    );
    const sources = explicit.length
      ? explicit
      : ownIncome.filter((source) => normalize(source.label) === "tunjangan");
    const source = sources[0];
    if (sources.length !== 1 || source.amount === null) continue;
    const value = Math.round(source.amount / 40);
    if (item.amount !== value)
      suggestions.push({
        kind: "zakat",
        item,
        value,
        base: source.amount,
        source,
      });
  }

  const empty = allocations.filter((item) => item.amount === null);
  const book = familyBook(snapshot);
  if (
    empty.length === 1 &&
    income.length > 0 &&
    income.every((item) => item.amount !== null) &&
    !book.legacy.length &&
    !book.extras &&
    book.remaining > 0 &&
    book.remaining <= MAX_AMOUNT &&
    !suggestions.some((suggestion) => suggestion.item.id === empty[0].id)
  ) {
    suggestions.push({
      kind: "remaining",
      item: empty[0],
      value: book.remaining,
    });
  }
  return suggestions;
}

export function positionsWithPhotos(snapshot: Snapshot): Set<string> {
  const ids = new Set<string>();
  const groupsWithPhotos = new Set<string>();
  const archivedExpensePositions = new Map<string, string>();
  for (const expense of snapshot.expenses) {
    if (expense.deleted_at) continue;
    const itemId =
      expense.converted_to === "allocation"
        ? expense.converted_id
        : expense.superseded_by_item_id;
    if (itemId) archivedExpensePositions.set(expense.id, itemId);
  }
  for (const file of snapshot.attachments) {
    if (file.status !== "ready") continue;
    if (file.income_item_id) ids.add(file.income_item_id);
    if (file.allocation_item_id) ids.add(file.allocation_item_id);
    if (file.group_id) groupsWithPhotos.add(file.group_id);
    const archived =
      file.expense_id && archivedExpensePositions.get(file.expense_id);
    if (archived) ids.add(archived);
  }
  const groups = new Map(
    snapshot.groups
      ?.filter(
        (group) =>
          group.status === "posted" &&
          !group.deleted_at &&
          groupsWithPhotos.has(group.id),
      )
      .map((group) => [group.id, group]) ?? [],
  );
  for (const member of snapshot.groupItems ?? []) {
    const group = groups.get(member.group_id);
    if (
      group &&
      !member.retired_at &&
      (group.purpose === "evidence" || member.posted === 1)
    )
      ids.add(member.item_id);
  }
  return ids;
}
