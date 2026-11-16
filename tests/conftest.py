import pytest
from yugioh_tools.models import Dataset


@pytest.fixture
def dataset() -> Dataset:
    return Dataset.model_validate(
        {
            "cards": [{"id": 1, "name": "Synthetic card"}],
            "sources": [{"id": "test", "title": "Fixture", "kind": "inference"}],
            "guides": [
                {
                    "id": "synthetic",
                    "title": "Other archetype",
                    "sections": [
                        {
                            "id": "overview",
                            "title": "Overview",
                            "body": "=never execute",
                        }
                    ],
                    "combos": [
                        {
                            "id": "test",
                            "title": "+literal",
                            "variant": "other",
                            "starters": [1],
                            "entry": "a",
                            "steps": [
                                {
                                    "id": "a",
                                    "action": "@literal",
                                    "cards": [1],
                                    "citations": ["test"],
                                }
                            ],
                            "outcomes": [
                                {
                                    "id": "end",
                                    "step": "a",
                                    "board": [1],
                                    "usage": "Use",
                                    "follow_up": "Recover",
                                }
                            ],
                            "review": "source-checked",
                            "citations": ["test"],
                        }
                    ],
                }
            ],
        }
    )
