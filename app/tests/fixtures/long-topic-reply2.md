Here are the remaining exercises.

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
      "id": "l3",
      "title": "The Sun",
      "summary": "A star at the centre; its light reaches Earth in about 8 minutes."
    },
    {
      "id": "l4",
      "title": "Moons",
      "summary": "Earth has one Moon; Mars has two; Ganymede and Titan are the largest moons."
    }
  ],
  "exercises": [
    {
      "id": "s3",
      "lesson": "l3",
      "type": "mcq",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "What is the Sun mostly made of?",
      "choices": [
        "Hydrogen",
        "Iron",
        "Oxygen"
      ],
      "answer": {
        "correct": [
          0
        ]
      },
      "explanation": "About three quarters hydrogen.",
      "variants": [
        {
          "prompt": "What is the second most common element in the Sun?",
          "choices": [
            "Carbon",
            "Helium",
            "Nitrogen"
          ],
          "answer": {
            "correct": [
              1
            ]
          },
          "explanation": "Helium is about a quarter."
        }
      ]
    },
    {
      "id": "s4",
      "lesson": "l3",
      "type": "short_text",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "What do we call the Sun's glowing outer atmosphere, seen in a total eclipse?",
      "answer": {
        "accepted": [
          "corona"
        ]
      },
      "explanation": "The corona shines around the Moon's shadow.",
      "variants": [
        {
          "prompt": "What do we call dark, cooler spots on the Sun's surface?",
          "answer": {
            "accepted": [
              "sunspots",
              "sunspot"
            ]
          },
          "explanation": "Sunspots are cooler areas."
        }
      ]
    },
    {
      "id": "s5",
      "lesson": "l3",
      "type": "true_false",
      "grading": "auto",
      "difficulty": 1,
      "prompt": "The Sun holds more than 99% of the solar system's mass.",
      "answer": {
        "value": true
      },
      "explanation": "About 99.8%.",
      "variants": [
        {
          "prompt": "Jupiter holds more mass than the Sun.",
          "answer": {
            "value": false
          },
          "explanation": "The Sun holds almost all of it."
        }
      ]
    },
    {
      "id": "s6",
      "lesson": "l4",
      "type": "numeric",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "How many moons does Mars have?",
      "answer": {
        "value": 2,
        "tolerance": 0,
        "unit": null
      },
      "explanation": "Phobos and Deimos.",
      "variants": [
        {
          "prompt": "How many moons does Earth have?",
          "answer": {
            "value": 1,
            "tolerance": 0,
            "unit": null
          },
          "explanation": "Just the Moon."
        }
      ]
    },
    {
      "id": "s7",
      "lesson": "l4",
      "type": "mcq",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "Which is the largest moon in the solar system?",
      "choices": [
        "Titan",
        "Ganymede",
        "Europa"
      ],
      "answer": {
        "correct": [
          1
        ]
      },
      "explanation": "Ganymede orbits Jupiter.",
      "variants": [
        {
          "prompt": "Which moon has a thick atmosphere?",
          "choices": [
            "Titan",
            "Io",
            "Phobos"
          ],
          "answer": {
            "correct": [
              0
            ]
          },
          "explanation": "Titan orbits Saturn."
        }
      ]
    },
    {
      "id": "s8",
      "lesson": "l4",
      "type": "short_text",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "Which planet does Titan orbit?",
      "answer": {
        "accepted": [
          "Saturn"
        ]
      },
      "explanation": "Titan is Saturn's largest moon.",
      "variants": [
        {
          "prompt": "Which planet does Ganymede orbit?",
          "answer": {
            "accepted": [
              "Jupiter"
            ]
          },
          "explanation": "Ganymede is Jupiter's largest moon."
        }
      ]
    },
    {
      "id": "s9",
      "lesson": "l4",
      "type": "true_false",
      "grading": "auto",
      "difficulty": 1,
      "prompt": "The Moon always shows the same face to Earth.",
      "answer": {
        "value": true
      },
      "explanation": "It is tidally locked.",
      "variants": [
        {
          "prompt": "We see every side of the Moon from Earth over a month.",
          "answer": {
            "value": false
          },
          "explanation": "One face always points at us."
        }
      ]
    },
    {
      "id": "s10",
      "lesson": "l4",
      "type": "mcq",
      "grading": "auto",
      "difficulty": 2,
      "prompt": "Which moon has active volcanoes?",
      "choices": [
        "Io",
        "Callisto",
        "Phobos"
      ],
      "answer": {
        "correct": [
          0
        ]
      },
      "explanation": "Io is the most volcanic body known.",
      "variants": [
        {
          "prompt": "Which moon may hide an ocean under its ice?",
          "choices": [
            "Deimos",
            "Europa",
            "Io"
          ],
          "answer": {
            "correct": [
              1
            ]
          },
          "explanation": "Europa likely has a subsurface ocean."
        }
      ]
    }
  ]
}
```
