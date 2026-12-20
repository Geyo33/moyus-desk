Answer plan:
1. p1 → 8
...
20. s10 → Io

The file is long, so here is the first part.

```json
{
  "format": "moyus-desk/topic",
  "version": 1,
  "meta": {
    "title": "Solar system: planets, Sun and moons",
    "description": "The planets, the Sun and the best-known moons (long topic test).",
    "level": "beginner",
    "uiLanguage": "en",
    "targetLanguage": null,
    "sources": [
      "general knowledge"
    ]
  },
  "session": {
    "exercisesPerCycle": 20,
    "passScore": 0.7
  },
  "lessons": [
    {
      "id": "l1",
      "title": "Order of the planets",
      "summary": "Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus, Neptune, from the Sun outwards."
    },
    {
      "id": "l2",
      "title": "Planet records",
      "summary": "Jupiter is the largest planet, Mercury the smallest; Venus is the hottest."
    },
    {
      "id": "l3",
      "title": "The Sun",
      "summary": "A star at the centre; its light reaches Earth in about 8 minutes."
    }
  ],
  "exercises": [
    {
      "id": "p1",
      "lesson": "l1",
      "type": "numeric",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "How many planets are in the solar system?",
      "answer": {
        "value": 8,
        "tolerance": 0,
        "unit": null
      },
      "explanation": "Pluto was reclassified as a dwarf planet in 2006.",
      "variants": [
        {
          "prompt": "How many planets lie between the Sun and Earth?",
          "answer": {
            "value": 2,
            "tolerance": 0,
            "unit": null
          },
          "explanation": "Mercury and Venus."
        }
      ]
    },
    {
      "id": "p2",
      "lesson": "l1",
      "type": "mcq",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "Which planet is closest to the Sun?",
      "choices": [
        "Venus",
        "Mercury",
        "Mars"
      ],
      "answer": {
        "correct": [
          1
        ]
      },
      "explanation": "Mercury orbits closest.",
      "variants": [
        {
          "prompt": "Which planet is farthest from the Sun?",
          "choices": [
            "Uranus",
            "Saturn",
            "Neptune"
          ],
          "answer": {
            "correct": [
              2
            ]
          },
          "explanation": "Neptune is the eighth planet."
        }
      ]
    },
    {
      "id": "p3",
      "lesson": "l1",
      "type": "short_text",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "Which planet comes right after Earth, going outwards?",
      "answer": {
        "accepted": [
          "Mars"
        ]
      },
      "explanation": "Earth is third, Mars fourth.",
      "variants": [
        {
          "prompt": "Which planet comes right before Earth, going outwards?",
          "answer": {
            "accepted": [
              "Venus"
            ]
          },
          "explanation": "Venus is second."
        }
      ]
    },
    {
      "id": "p4",
      "lesson": "l1",
      "type": "true_false",
      "grading": "auto",
      "difficulty": 1,
      "prompt": "Saturn is the sixth planet from the Sun.",
      "answer": {
        "value": true
      },
      "explanation": "Jupiter is fifth, Saturn sixth.",
      "variants": [
        {
          "prompt": "Uranus is the sixth planet from the Sun.",
          "answer": {
            "value": false
          },
          "explanation": "Uranus is seventh."
        }
      ]
    },
    {
      "id": "p5",
      "lesson": "l1",
      "type": "numeric",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "What position is Jupiter in, counting from the Sun?",
      "answer": {
        "value": 5,
        "tolerance": 0,
        "unit": null
      },
      "explanation": "Mercury, Venus, Earth, Mars, then Jupiter.",
      "variants": [
        {
          "prompt": "What position is Neptune in, counting from the Sun?",
          "answer": {
            "value": 8,
            "tolerance": 0,
            "unit": null
          },
          "explanation": "It is the last of the eight."
        }
      ]
    },
    {
      "id": "p6",
      "lesson": "l2",
      "type": "mcq",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "Which is the largest planet?",
      "choices": [
        "Saturn",
        "Jupiter",
        "Neptune"
      ],
      "answer": {
        "correct": [
          1
        ]
      },
      "explanation": "Jupiter is more than twice the mass of all other planets together.",
      "variants": [
        {
          "prompt": "Which is the smallest planet?",
          "choices": [
            "Mercury",
            "Mars",
            "Venus"
          ],
          "answer": {
            "correct": [
              0
            ]
          },
          "explanation": "Mercury is the smallest."
        }
      ]
    },
    {
      "id": "p7",
      "lesson": "l2",
      "type": "true_false",
      "grading": "auto",
      "difficulty": 1,
      "prompt": "Venus is hotter than Mercury.",
      "answer": {
        "value": true
      },
      "explanation": "Its thick atmosphere traps heat.",
      "variants": [
        {
          "prompt": "Mercury is the hottest planet.",
          "answer": {
            "value": false
          },
          "explanation": "Venus is hotter."
        }
      ]
    },
    {
      "id": "p8",
      "lesson": "l2",
      "type": "short_text",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "Which planet is known as the Red Planet?",
      "answer": {
        "accepted": [
          "Mars"
        ]
      },
      "explanation": "Iron oxide on its surface makes it look red.",
      "variants": [
        {
          "prompt": "Which planet is known for its bright rings?",
          "answer": {
            "accepted": [
              "Saturn"
            ]
          },
          "explanation": "Saturn has the most visible rings."
        }
      ]
    },
    {
      "id": "p9",
      "lesson": "l2",
      "type": "true_false",
      "grading": "auto",
      "difficulty": 1,
      "prompt": "Earth is the largest rocky planet.",
      "answer": {
        "value": true
      },
      "explanation": "Of Mercury, Venus, Earth and Mars, Earth is the largest.",
      "variants": [
        {
          "prompt": "Mars is larger than Earth.",
          "answer": {
            "value": false
          },
          "explanation": "Mars is about half Earth's width."
        }
      ]
    },
    {
      "id": "p10",
      "lesson": "l2",
      "type": "mcq",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "Which planet spins on its side?",
      "choices": [
        "Uranus",
        "Mars",
        "Venus"
      ],
      "answer": {
        "correct": [
          0
        ]
      },
      "explanation": "Uranus is tilted about 98 degrees.",
      "variants": [
        {
          "prompt": "Which planet spins backwards compared with most?",
          "choices": [
            "Jupiter",
            "Venus",
            "Earth"
          ],
          "answer": {
            "correct": [
              1
            ]
          },
          "explanation": "Venus rotates retrograde."
        }
      ]
    },
    {
      "id": "s1",
      "lesson": "l3",
      "type": "true_false",
      "grading": "auto",
      "difficulty": 1,
      "prompt": "The Sun is a star.",
      "answer": {
        "value": true
      },
      "explanation": "It is a yellow dwarf star.",
      "variants": [
        {
          "prompt": "The Sun is a planet.",
          "answer": {
            "value": false
          },
          "explanation": "It is a star."
        }
      ]
    },
    {
      "id": "s2",
      "lesson": "l3",
      "type": "numeric",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "About how many minutes does sunlight take to reach Earth?",
      "answer": {
        "value": 8,
        "tolerance": 0,
        "unit": null
      },
      "explanation": "About 8 minutes and 20 seconds.",
      "variants": [
        {
          "prompt": "About how many seconds does moonlight take to reach Earth?",
          "answer": {
            "value": 1,
            "tolerance": 0,
            "unit": null
          },
          "explanation": "A little over 1 second."
        }
      ]
    }
  ],
  "continues": true
}
```
