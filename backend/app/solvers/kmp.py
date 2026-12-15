"""Knuth-Morris-Pratt: the prefix function of a pattern."""

from dataclasses import dataclass

from kitzur_contracts.final_keys import SequenceFinalKey

from app import messages
from app.solvers.limits import PATTERN_MAX
from app.solvers.types import SolverInputError, solver_key
from app.solvers.validation import require_at_most


@dataclass(frozen=True)
class KmpPrefixResult:
    """The prefix function of a pattern.

    Attributes:
        pattern: The pattern.
        pi: ``pi[i]`` is the length of the longest proper prefix of ``pattern[0..i]`` that is
            also its suffix (0-based positions, values as in CLRS).
    """

    pattern: str
    pi: list[int]

    def sequence_key(self) -> SequenceFinalKey:
        """Return the prefix function values as an ordered sequence key.

        Raises:
            SolverInputError: If the pattern has more values than a sequence key holds.
        """
        return solver_key(SequenceFinalKey, items=[str(value) for value in self.pi], ordered=True)


def solve_kmp_prefix(pattern: str) -> KmpPrefixResult:
    """Compute the prefix function of a pattern.

    Positions are Python string positions, so code points: a Hebrew letter with niqqud or any
    base character with a combining mark counts as more than one position. Exam patterns are
    plain letters, where the two agree.

    Args:
        pattern: A non-empty pattern of at most ``PATTERN_MAX`` characters.

    Returns:
        The pattern and its prefix function.

    Raises:
        SolverInputError: If the pattern is empty or too long.
    """
    if not pattern:
        raise SolverInputError(messages.EMPTY_PATTERN)
    require_at_most(len(pattern), PATTERN_MAX, messages.PATTERN_TOO_LONG)
    pi = [0] * len(pattern)
    k = 0
    for i in range(1, len(pattern)):
        while k > 0 and pattern[i] != pattern[k]:
            k = pi[k - 1]
        if pattern[i] == pattern[k]:
            k += 1
        pi[i] = k
    return KmpPrefixResult(pattern=pattern, pi=pi)
