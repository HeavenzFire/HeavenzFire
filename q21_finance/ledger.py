"""Educational, in-memory double-entry ledger primitives.

This module records accounting facts only. It has no bank, payment, transfer,
custody, or money-movement integrations. Amounts are integer minor units.
"""
from dataclasses import dataclass
from datetime import date
from enum import Enum
from typing import Iterable


class NormalSide(str, Enum):
    DEBIT = "debit"
    CREDIT = "credit"


@dataclass(frozen=True)
class Account:
    code: str
    name: str
    normal_side: NormalSide
    fund_id: str
    restricted: bool = False
    active: bool = True


@dataclass(frozen=True)
class Posting:
    account_code: str
    side: NormalSide
    amount_minor: int
    fund_id: str
    program_id: str | None = None
    grant_id: str | None = None
    restriction_tag: str | None = None


@dataclass(frozen=True)
class JournalEntry:
    entry_id: str
    effective_date: date
    description: str
    postings: tuple[Posting, ...]
    source_reference: str
    created_by: str


class LedgerError(ValueError):
    """Raised when a journal violates accounting or fund controls."""


class Ledger:
    """Validates and stores balanced entries; it never moves money."""

    def __init__(self, accounts: Iterable[Account]):
        self._accounts = {a.code: a for a in accounts}
        if len(self._accounts) == 0:
            raise LedgerError("At least one account is required")
        if len(self._accounts) != len(tuple(accounts)) if not isinstance(accounts, (list, tuple)) else False:
            raise LedgerError("Duplicate account codes")
        self._entries: dict[str, JournalEntry] = {}

    @property
    def entries(self) -> tuple[JournalEntry, ...]:
        return tuple(self._entries.values())

    def post(self, entry: JournalEntry) -> JournalEntry:
        if not entry.entry_id.strip() or entry.entry_id in self._entries:
            raise LedgerError("Entry ID must be non-empty and unique")
        if not entry.description.strip() or not entry.source_reference.strip():
            raise LedgerError("Description and source reference are required")
        if len(entry.postings) < 2:
            raise LedgerError("A journal requires at least two postings")

        debit_total = credit_total = 0
        for line in entry.postings:
            if isinstance(line.amount_minor, bool) or not isinstance(line.amount_minor, int):
                raise LedgerError("Amounts must be integer minor units")
            if line.amount_minor <= 0:
                raise LedgerError("Posting amounts must be positive")
            account = self._accounts.get(line.account_code)
            if account is None or not account.active:
                raise LedgerError(f"Unknown or inactive account: {line.account_code}")
            if line.fund_id != account.fund_id:
                raise LedgerError("Posting fund does not match account fund")
            if account.restricted and not (line.program_id and line.restriction_tag):
                raise LedgerError("Restricted account requires program and restriction tag")
            if line.side == NormalSide.DEBIT:
                debit_total += line.amount_minor
            elif line.side == NormalSide.CREDIT:
                credit_total += line.amount_minor
            else:
                raise LedgerError("Invalid posting side")

        if debit_total != credit_total:
            raise LedgerError("Journal is unbalanced: debits must equal credits")
        self._entries[entry.entry_id] = entry
        return entry


def pediatric_fund_accounts() -> tuple[Account, ...]:
    """Illustrative chart; configure codes and restrictions with an accountant."""
    return (
        Account("1000", "Cash - operating (book balance only)", NormalSide.DEBIT, "GENERAL"),
        Account("1100", "Receivable - grants", NormalSide.DEBIT, "GENERAL"),
        Account("2000", "Accounts payable", NormalSide.CREDIT, "GENERAL"),
        Account("3000", "Unrestricted net assets", NormalSide.CREDIT, "GENERAL"),
        Account("3100", "Restricted pediatric program net assets", NormalSide.CREDIT, "PEDIATRIC", True),
        Account("4000", "Contributions - unrestricted", NormalSide.CREDIT, "GENERAL"),
        Account("4100", "Contributions - restricted pediatric", NormalSide.CREDIT, "PEDIATRIC", True),
        Account("5000", "Pediatric program expense", NormalSide.DEBIT, "PEDIATRIC", True),
        Account("5100", "Administration expense", NormalSide.DEBIT, "GENERAL"),
    )
