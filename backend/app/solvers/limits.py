"""Size limits of solver inputs.

Developer note: the input limits keep an AI-written variant from hanging or exhausting a worker
(plan rule 6 feeds variant parameters straight into a solver), while staying far above any exam
instance. Answer-key bounds live in ``kitzur_contracts.limits``.
"""

from kitzur_contracts.limits import SEQUENCE_ITEM_MAX, SHORT_ID_MAX

# Knapsack: an exam table fits on a page; the cell cap bounds the table's memory and time.
KNAPSACK_ITEMS_MAX = 50
KNAPSACK_CAPACITY_MAX = 5_000
KNAPSACK_CELLS_MAX = 50_000
# An item id is a sequence key item.
ITEM_ID_MAX = SEQUENCE_ITEM_MAX

# Graphs: a node is an edge endpoint in a key, so its name is a short id.
GRAPH_NODES_MAX = 50
GRAPH_EDGES_MAX = 200
NODE_ID_MAX = SHORT_ID_MAX

# KMP: a pattern an exam can print on one line.
PATTERN_MAX = 200

# Huffman: an alphabet an exam table can list.
HUFFMAN_SYMBOLS_MAX = 50
