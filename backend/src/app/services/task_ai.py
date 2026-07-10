"""Mocked AI utilities for task question generation and marking guide parsing.

Both functions return fixed hardcoded data now.
Real implementation will call Gemini with the provided doc/text and parse the
structured JSON response — replacing only the function body, not the signature.

Shape contracts are identical to the Pydantic schemas:
  generate_questions_from_source → list matching QuestionBase
  parse_marking_guide_from_source → list matching MarkingGuideQuestion
"""

from __future__ import annotations


async def generate_questions_from_source(
    source_text: str | None = None,
    file_url: str | None = None,
) -> list[dict]:
    """Return a preview question structure (NOT saved to DB).

    Mocked: always returns the same two questions with sub-questions.
    Real impl: call Gemini with doc/text, parse response JSON into this shape.

    Shape (matches QuestionBase schema):
        [
            {
                "number": 1,
                "text": "Main question text",
                "score": 10,
                "sub_questions": [
                    {"number": 1, "text": "Sub-question text", "score": 5},
                    {"number": 2, "text": "Sub-question text", "score": 5},
                ],
            },
            ...
        ]
    """
    return [
        {
            "number": 1,
            "text": "Explain the concept of polymorphism in Object-Oriented Programming.",
            "score": 10,
            "sub_questions": [
                {"number": 1, "text": "Define polymorphism in your own words.", "score": 5},
                {"number": 2, "text": "Give two real-world code examples of polymorphism.", "score": 5},
            ],
        },
        {
            "number": 2,
            "text": "Describe the SOLID design principles.",
            "score": 15,
            "sub_questions": [
                {"number": 1, "text": "Name and define all five SOLID principles.", "score": 10},
                {
                    "number": 2,
                    "text": "Explain which principle is hardest to apply in practice and why.",
                    "score": 5,
                },
            ],
        },
    ]


async def parse_marking_guide_from_source(
    source_text: str | None = None,
    file_url: str | None = None,
) -> list[dict]:
    """Parse a marking guide document or text and return structured JSON.

    Mocked: always returns the same fixed guide in question-list form.
    Real impl: call Gemini with doc/text, parse response into this shape.

    Shape (matches MarkingGuideQuestion schema — mirrors QuestionBase with
    MarkingGuideSubQuestion instead of SubQuestionBase):
        [
            {
                "number": 1,
                "text": "Main question text",
                "score": 10,
                "sub_questions": [
                    {
                        "number": 1,
                        "text": "Sub-question text",
                        "score": 5,
                        "sample_answer": "...",
                        "marking_note": "...",
                    },
                    ...
                ],
            },
            ...
        ]
    """
    return [
        {
            "number": 1,
            "text": "Explain the concept of polymorphism in Object-Oriented Programming.",
            "score": 10,
            "sub_questions": [
                {
                    "number": 1,
                    "text": "Define polymorphism in your own words.",
                    "score": 5,
                    "sample_answer": (
                        "Polymorphism is the ability of different objects to respond to the same "
                        "interface or method call in different ways."
                    ),
                    "marking_note": (
                        "Award full marks for mentioning both runtime (method overriding) and "
                        "compile-time (method overloading) polymorphism."
                    ),
                },
                {
                    "number": 2,
                    "text": "Give two real-world code examples of polymorphism.",
                    "score": 5,
                    "sample_answer": (
                        "Example 1: method overriding in Java where Animal.speak() is overridden by "
                        "Dog.speak() and Cat.speak(). "
                        "Example 2: duck typing in Python where any object with a .draw() method can "
                        "be used in a draw_all() function."
                    ),
                    "marking_note": (
                        "Must provide two distinct, clearly explained examples. "
                        "Deduct 2 marks for each missing or vague example."
                    ),
                },
            ],
        },
        {
            "number": 2,
            "text": "Describe the SOLID design principles.",
            "score": 15,
            "sub_questions": [
                {
                    "number": 1,
                    "text": "Name and define all five SOLID principles.",
                    "score": 10,
                    "sample_answer": (
                        "S - Single Responsibility Principle: a class should have one reason to change. "
                        "O - Open/Closed Principle: open for extension, closed for modification. "
                        "L - Liskov Substitution Principle: subtypes must be substitutable for their base types. "
                        "I - Interface Segregation Principle: clients should not depend on unused interfaces. "
                        "D - Dependency Inversion Principle: depend on abstractions, not concretions."
                    ),
                    "marking_note": (
                        "Award 2 marks per correctly named and defined principle. "
                        "Full name + a one-line definition is required for full marks."
                    ),
                },
                {
                    "number": 2,
                    "text": "Explain which principle is hardest to apply in practice and why.",
                    "score": 5,
                    "sample_answer": (
                        "The Dependency Inversion Principle is hardest to apply because it requires "
                        "restructuring entire architectural layers to depend on interfaces rather than "
                        "concrete implementations, demanding discipline in large codebases."
                    ),
                    "marking_note": (
                        "Accept any principle with a well-reasoned justification. "
                        "Award 3/5 for a correct justification without a practical example."
                    ),
                },
            ],
        },
    ]
