import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from exact_mis import solve_exact, solve_exhaustive
from numpy_mis import solve_numpy
from verify import mis_penalty_score, verify_independent_set

class MISolverTests(unittest.TestCase):
    def test_numpy_and_highs_match_exhaustive_oracle(self):
        graphs = [
            ((0,1,1,0),(1,0,0,1),(1,0,0,1),(0,1,1,0)),
            ((0,0,0),(0,0,0),(0,0,0)),
            ((0,1,1,1),(1,0,1,0),(1,1,0,1),(1,0,1,0)),
        ]
        for graph in graphs:
            exact = solve_exact(graph)
            oracle = solve_exhaustive(graph)
            heuristic = solve_numpy(graph, seed=17, restarts=64)
            self.assertTrue(exact["certified"])
            self.assertEqual(exact["alpha"], oracle["alpha"])
            self.assertTrue(verify_independent_set(graph, heuristic["selected"])["feasible"])
            self.assertLessEqual(heuristic["size"], exact["alpha"])

    def test_penalty_objective_has_independent_set_optimum(self):
        graph = ((0,1,0),(1,0,1),(0,1,0))
        feasible = (1,0,1)
        infeasible = (1,1,0)
        self.assertEqual(mis_penalty_score(graph, feasible), 2)
        self.assertEqual(mis_penalty_score(graph, infeasible), 0)

    def test_exact_solver_certifies_cycle_and_complete_graph(self):
        cycle = tuple(tuple(0 if i == j else int((i-j) % 5 in (1,4)) for j in range(5)) for i in range(5))
        complete = tuple(tuple(int(i != j) for j in range(5)) for i in range(5))
        self.assertEqual(solve_exact(cycle)["alpha"], 2)
        self.assertEqual(solve_exact(complete)["alpha"], 1)

    def test_heuristic_reproducible_and_bounded(self):
        graph = ((0,1,0,0),(1,0,1,0),(0,1,0,1),(0,0,1,0))
        a = solve_numpy(graph, seed=99, restarts=32)
        b = solve_numpy(graph, seed=99, restarts=32)
        self.assertEqual(a, b)
        self.assertTrue(a["feasible"])

    def test_invalid_graphs_rejected(self):
        with self.assertRaises(ValueError): solve_exact(((0,1),(0,0)))
        with self.assertRaises(ValueError): solve_numpy(((0,0),(0,1)), seed=1)

if __name__ == "__main__":
    unittest.main()
