# Technical evidence method

A result is only as strong as its reproducibility trail.

1. Pin source to an immutable commit.
2. Hash every input, configuration, and output.
3. Record environment, dependencies, command, and exit code.
4. Define tolerances before observing results.
5. Report test counts with their denominator and retained output.
6. Separate code correctness, numerical consistency, and real-world validity.
7. Preserve failures, skipped tests, uncertainty, and limitations.
8. Enable a second operator to repeat the procedure.

A passing unit-test suite is not proof of clinical validity. A configured worker is not proof of a running worker. A successful CI workflow is not proof of deployment.
