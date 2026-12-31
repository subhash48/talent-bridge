"""Questions a small business can pick for a job's video application, each one job-related and answerable in about a
minute. `topics` are words in a job's title, requirements, shift or summary that make a question a likely fit; a
question without topics fits any job (services/questions/suggest.py)."""

from dataclasses import dataclass


@dataclass(frozen=True)
class LibraryQuestion:
    key: str
    prompt: str
    category: str
    topics: tuple[str, ...] = ()


CATEGORIES = {
    "experience": "Experience",
    "customers": "Customers",
    "teamwork": "Teamwork",
    "availability": "Availability",
    "skills": "Skills for the job",
    "motivation": "Motivation",
}

LIBRARY: tuple[LibraryQuestion, ...] = (
    LibraryQuestion(
        "relevant_experience", "What experience do you have that would help you in this job?", "experience"
    ),
    LibraryQuestion(
        "proud_of_work", "Tell us about a piece of work you're proud of. What did you do yourself?", "experience"
    ),
    LibraryQuestion(
        "learn_new_task",
        "Tell us about a time you had to learn a new task quickly. How did you go about it?",
        "experience",
    ),
    LibraryQuestion(
        "solved_problem",
        "Describe a problem you solved at work without being asked. What happened?",
        "experience",
    ),
    LibraryQuestion(
        "unhappy_customer",
        "Tell us about a time you helped a customer who was unhappy. What did you do?",
        "customers",
        ("customer", "cashier", "server", "barista", "retail", "sales", "front desk", "reception", "host", "store"),
    ),
    LibraryQuestion(
        "great_service",
        "What does great customer service look like to you? Give an example from your own experience.",
        "customers",
        ("customer", "service", "server", "barista", "retail", "hospitality", "guest", "shop"),
    ),
    LibraryQuestion(
        "busy_shift",
        "Describe a busy shift you've worked. How did you keep up and stay organised?",
        "experience",
        ("shift", "kitchen", "restaurant", "cafe", "café", "barista", "server", "cook", "bar", "rush", "fast"),
    ),
    LibraryQuestion(
        "team_example",
        "Tell us about a time you worked as part of a team to get something done.",
        "teamwork",
    ),
    LibraryQuestion(
        "disagreement",
        "Tell us about a time you disagreed with a coworker. How did you handle it?",
        "teamwork",
    ),
    LibraryQuestion(
        "availability",
        "Which days and times are you available to work, and are there any you can't?",
        "availability",
        ("shift", "weekend", "evening", "morning", "part-time", "part time", "hours", "days", "schedule"),
    ),
    LibraryQuestion("start_date", "When would you be able to start?", "availability"),
    LibraryQuestion(
        "cash_handling",
        "Tell us about any experience you have handling cash or using a till or point-of-sale system.",
        "skills",
        ("cash", "till", "register", "cashier", "pos", "point of sale", "checkout", "retail"),
    ),
    LibraryQuestion(
        "kitchen_experience",
        "Tell us about your experience preparing food or working in a kitchen.",
        "skills",
        ("kitchen", "cook", "chef", "food", "prep", "line", "restaurant", "baker", "bakery", "dishwasher"),
    ),
    LibraryQuestion(
        "food_safety",
        "How do you keep food safe and your work area clean during a shift?",
        "skills",
        ("food", "kitchen", "cook", "hygiene", "food safety", "food handler", "cafe", "café", "restaurant"),
    ),
    LibraryQuestion(
        "certifications",
        "Do you hold any certificates or licences this job needs, such as a food handler card or a driver's "
        "licence? Tell us about them.",
        "skills",
        ("licence", "license", "certificate", "certified", "card", "permit", "driver", "food handler", "forklift"),
    ),
    LibraryQuestion(
        "safety_first",
        "How do you make sure a job is done safely and correctly? Give an example.",
        "skills",
        ("safety", "warehouse", "construction", "forklift", "lifting", "tools", "equipment", "site", "install"),
    ),
    LibraryQuestion(
        "cleaning_standards",
        "Tell us about your experience cleaning or keeping a workspace tidy. How do you know it's done well?",
        "skills",
        ("clean", "cleaning", "janitor", "housekeeping", "custodian", "tidy", "sanit"),
    ),
    LibraryQuestion(
        "driving_delivery",
        "Tell us about your experience driving for work or making deliveries.",
        "skills",
        ("driver", "driving", "delivery", "deliveries", "courier", "van", "route"),
    ),
    LibraryQuestion(
        "stock_inventory",
        "Describe your experience stocking shelves, receiving deliveries or keeping track of inventory.",
        "skills",
        ("stock", "inventory", "shelves", "warehouse", "receiving", "store", "retail", "stocker"),
    ),
    LibraryQuestion(
        "phone_scheduling",
        "Tell us about your experience answering phones, booking appointments or keeping a schedule.",
        "skills",
        ("phone", "reception", "receptionist", "front desk", "appointment", "booking", "schedule", "admin"),
    ),
    LibraryQuestion(
        "why_this_job",
        "Why are you interested in this job, and what would you like to learn here?",
        "motivation",
    ),
    LibraryQuestion(
        "manager_would_say",
        "What would a past manager or teacher say you do well?",
        "motivation",
    ),
)

BY_KEY = {question.key: question for question in LIBRARY}
