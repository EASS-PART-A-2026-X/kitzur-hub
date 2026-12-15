"""Size limits of solver inputs and of the answer keys they export.

Developer note: the key limits mirror ``kitzur_contracts.limits`` from stage 3.5
(``SEQUENCE_ITEMS_MAX``, ``SEQUENCE_ITEM_MAX``, ``EDGE_LIST_MAX``, ``SHORT_ID_MAX``,
``EXACT_STRING_MAX``); ``tests/test_solvers_keys.py`` pins them until stage 3.8 imports them.
The input limits keep an AI-written variant from hanging or exhausting a worker (plan rule 6
feeds variant parameters straight into a solver), while staying far above any exam instance.
"""

# Answer keys (the 3.5 ``final`` formats).
SEQUENCE_ITEMS_MAX = 50
SEQUENCE_ITEM_MAX = 40
EDGE_LIST_MAX = 100
SHORT_ID_MAX = 20
EXACT_STRING_MAX = 200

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
