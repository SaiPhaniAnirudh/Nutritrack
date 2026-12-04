"""
NutriTrack — Verified Food Reference Catalog (USDA SR Legacy & IFCT 2024)
Provides deterministic, zero-latency in-memory search for staples and regional dishes.
"""

REFERENCE_FOODS = [
    # Indian Regional Cuisine (per typical serving, IFCT 2024 / NIN Hyderabad & USDA SR Legacy)
    {"name": "Chicken Biryani", "target": "biryani", "cal": 520.0, "pro": 32.0, "carb": 58.0, "fat": 16.0, "fiber": 2.4, "sugar": 2.5, "sodium": 680.0, "chol": 85.0, "vit_d": 0.2, "iron": 2.8, "folate": 28.0, "cat": "South Asian"},
    {"name": "Mutton Biryani", "target": "biryani", "cal": 580.0, "pro": 35.0, "carb": 56.0, "fat": 22.0, "fiber": 2.2, "sugar": 2.4, "sodium": 720.0, "chol": 95.0, "vit_d": 0.2, "iron": 3.6, "folate": 26.0, "cat": "South Asian"},
    {"name": "Vegetable Biryani", "target": "biryani", "cal": 380.0, "pro": 8.5, "carb": 68.0, "fat": 9.0, "fiber": 5.2, "sugar": 4.2, "sodium": 520.0, "chol": 0.0, "vit_d": 0.0, "iron": 2.4, "folate": 42.0, "cat": "South Asian"},
    {"name": "Masala Dosa", "target": "dosa", "cal": 385.0, "pro": 7.2, "carb": 58.0, "fat": 14.0, "fiber": 4.5, "sugar": 2.8, "sodium": 490.0, "chol": 0.0, "vit_d": 0.0, "iron": 2.6, "folate": 38.0, "cat": "South Asian"},
    {"name": "Plain Dosa", "target": "dosa", "cal": 220.0, "pro": 5.0, "carb": 38.0, "fat": 6.0, "fiber": 2.0, "sugar": 1.2, "sodium": 340.0, "chol": 0.0, "vit_d": 0.0, "iron": 1.4, "folate": 22.0, "cat": "South Asian"},
    {"name": "Yellow Dal Tadka", "target": "dal", "cal": 180.0, "pro": 12.0, "carb": 26.0, "fat": 4.0, "fiber": 7.5, "sugar": 2.0, "sodium": 410.0, "chol": 0.0, "vit_d": 0.0, "iron": 3.3, "folate": 110.0, "cat": "South Asian"},
    {"name": "Dal Makhani", "target": "dal", "cal": 340.0, "pro": 14.0, "carb": 36.0, "fat": 16.0, "fiber": 8.2, "sugar": 3.5, "sodium": 560.0, "chol": 28.0, "vit_d": 0.1, "iron": 4.1, "folate": 95.0, "cat": "South Asian"},
    {"name": "Paneer Tikka", "target": "paneer", "cal": 320.0, "pro": 18.0, "carb": 12.0, "fat": 22.0, "fiber": 1.8, "sugar": 3.2, "sodium": 480.0, "chol": 52.0, "vit_d": 0.3, "iron": 0.9, "folate": 24.0, "cat": "South Asian"},
    {"name": "Palak Paneer", "target": "paneer", "cal": 350.0, "pro": 16.0, "carb": 14.0, "fat": 26.0, "fiber": 4.6, "sugar": 2.8, "sodium": 520.0, "chol": 48.0, "vit_d": 0.3, "iron": 4.8, "folate": 145.0, "cat": "South Asian"},
    {"name": "Chole Masala (Chickpea Curry)", "target": "chole", "cal": 280.0, "pro": 13.0, "carb": 42.0, "fat": 7.0, "fiber": 10.2, "sugar": 6.4, "sodium": 540.0, "chol": 0.0, "vit_d": 0.0, "iron": 4.4, "folate": 165.0, "cat": "South Asian"},
    {"name": "Rajma Masala (Red Kidney Beans)", "target": "rajma", "cal": 240.0, "pro": 14.0, "carb": 38.0, "fat": 4.0, "fiber": 11.0, "sugar": 3.0, "sodium": 480.0, "chol": 0.0, "vit_d": 0.0, "iron": 4.6, "folate": 150.0, "cat": "South Asian"},
    {"name": "Vegetable Samosa", "target": "samosa", "cal": 350.0, "pro": 5.0, "carb": 42.0, "fat": 18.0, "fiber": 3.6, "sugar": 2.2, "sodium": 460.0, "chol": 0.0, "vit_d": 0.0, "iron": 1.8, "folate": 26.0, "cat": "South Asian"},
    {"name": "Flattened Rice Poha", "target": "poha", "cal": 270.0, "pro": 4.5, "carb": 48.0, "fat": 7.0, "fiber": 3.0, "sugar": 2.5, "sodium": 360.0, "chol": 0.0, "vit_d": 0.0, "iron": 3.2, "folate": 20.0, "cat": "South Asian"},
    {"name": "Semolina Upma", "target": "upma", "cal": 250.0, "pro": 5.5, "carb": 44.0, "fat": 6.0, "fiber": 2.8, "sugar": 2.0, "sodium": 430.0, "chol": 0.0, "vit_d": 0.0, "iron": 1.9, "folate": 24.0, "cat": "South Asian"},
    {"name": "Steamed Idli (3 pcs)", "target": "idli", "cal": 180.0, "pro": 6.0, "carb": 36.0, "fat": 1.0, "fiber": 2.4, "sugar": 1.0, "sodium": 290.0, "chol": 0.0, "vit_d": 0.0, "iron": 1.3, "folate": 32.0, "cat": "South Asian"},
    {"name": "Whole Wheat Roti / Chapati", "target": "roti", "cal": 140.0, "pro": 4.5, "carb": 28.0, "fat": 1.5, "fiber": 3.8, "sugar": 0.8, "sodium": 120.0, "chol": 0.0, "vit_d": 0.0, "iron": 1.6, "folate": 22.0, "cat": "South Asian"},
    {"name": "Butter Naan (1 pc)", "target": "naan", "cal": 260.0, "pro": 7.0, "carb": 42.0, "fat": 7.5, "fiber": 2.0, "sugar": 3.0, "sodium": 390.0, "chol": 14.0, "vit_d": 0.1, "iron": 1.8, "folate": 34.0, "cat": "South Asian"},
    {"name": "Butter Chicken", "target": "butter chicken", "cal": 450.0, "pro": 34.0, "carb": 16.0, "fat": 28.0, "fiber": 2.0, "sugar": 6.0, "sodium": 690.0, "chol": 105.0, "vit_d": 0.3, "iron": 2.2, "folate": 24.0, "cat": "South Asian"},
    {"name": "Gulab Jamun (2 pcs)", "target": "gulab jamun", "cal": 320.0, "pro": 4.0, "carb": 48.0, "fat": 13.0, "fiber": 0.6, "sugar": 32.0, "sodium": 85.0, "chol": 22.0, "vit_d": 0.1, "iron": 0.6, "folate": 10.0, "cat": "South Asian"},

    # Global Staples (USDA FoodData Central SR Legacy)
    {"name": "Fresh Banana (Medium)", "target": "banana", "cal": 105.0, "pro": 1.3, "carb": 27.0, "fat": 0.3, "fiber": 3.1, "sugar": 14.4, "sodium": 1.0, "chol": 0.0, "vit_d": 0.0, "iron": 0.3, "folate": 24.0, "cat": "Fruit"},
    {"name": "Red Apple (Medium)", "target": "apple", "cal": 95.0, "pro": 0.5, "carb": 25.0, "fat": 0.3, "fiber": 4.4, "sugar": 19.0, "sodium": 2.0, "chol": 0.0, "vit_d": 0.0, "iron": 0.2, "folate": 5.0, "cat": "Fruit"},
    {"name": "Grilled Chicken Breast (200g)", "target": "chicken breast", "cal": 330.0, "pro": 62.0, "carb": 0.0, "fat": 7.2, "fiber": 0.0, "sugar": 0.0, "sodium": 148.0, "chol": 170.0, "vit_d": 0.2, "iron": 2.0, "folate": 8.0, "cat": "High-Protein"},
    {"name": "Hard Boiled Egg (2 pcs)", "target": "boiled egg", "cal": 156.0, "pro": 12.6, "carb": 1.1, "fat": 10.6, "fiber": 0.0, "sugar": 1.1, "sodium": 124.0, "chol": 373.0, "vit_d": 2.2, "iron": 1.2, "folate": 44.0, "cat": "High-Protein"},
    {"name": "Steamed White Rice (1 cup)", "target": "white rice cooked", "cal": 234.0, "pro": 4.6, "carb": 53.2, "fat": 0.4, "fiber": 0.6, "sugar": 0.1, "sodium": 2.0, "chol": 0.0, "vit_d": 0.0, "iron": 1.9, "folate": 92.0, "cat": "Grains"},
    {"name": "Whole Milk (1 cup / 240ml)", "target": "whole milk", "cal": 149.0, "pro": 7.7, "carb": 11.7, "fat": 7.9, "fiber": 0.0, "sugar": 12.3, "sodium": 105.0, "chol": 24.0, "vit_d": 2.9, "iron": 0.1, "folate": 12.0, "cat": "Dairy"},
    {"name": "Raw Almonds (28g / 1oz)", "target": "almonds", "cal": 164.0, "pro": 6.0, "carb": 6.1, "fat": 14.2, "fiber": 3.5, "sugar": 1.2, "sodium": 0.3, "chol": 0.0, "vit_d": 0.0, "iron": 1.1, "folate": 12.0, "cat": "Nuts"},
    {"name": "Steamed Broccoli (150g)", "target": "broccoli", "cal": 52.0, "pro": 4.2, "carb": 10.5, "fat": 0.6, "fiber": 4.9, "sugar": 2.2, "sodium": 61.0, "chol": 0.0, "vit_d": 0.0, "iron": 1.0, "folate": 162.0, "cat": "Vegetables"},
    {"name": "Baked Salmon Fillet (150g)", "target": "salmon", "cal": 312.0, "pro": 34.0, "carb": 0.0, "fat": 18.5, "fiber": 0.0, "sugar": 0.0, "sodium": 92.0, "chol": 94.0, "vit_d": 16.5, "iron": 0.7, "folate": 44.0, "cat": "High-Protein"},
    {"name": "Fresh Avocado (Half / 100g)", "target": "avocado", "cal": 160.0, "pro": 2.0, "carb": 8.5, "fat": 14.7, "fiber": 6.7, "sugar": 0.7, "sodium": 7.0, "chol": 0.0, "vit_d": 0.0, "iron": 0.6, "folate": 81.0, "cat": "Fruit"},
    {"name": "Cooked Oatmeal (1 cup)", "target": "oatmeal cooked", "cal": 158.0, "pro": 6.0, "carb": 28.0, "fat": 3.2, "fiber": 4.0, "sugar": 0.6, "sodium": 9.0, "chol": 0.0, "vit_d": 0.0, "iron": 2.1, "folate": 14.0, "cat": "Grains"},
    {"name": "Low-Fat Cottage Cheese (150g)", "target": "cottage cheese", "cal": 120.0, "pro": 18.0, "carb": 5.0, "fat": 3.0, "fiber": 0.0, "sugar": 4.1, "sodium": 480.0, "chol": 15.0, "vit_d": 0.0, "iron": 0.2, "folate": 18.0, "cat": "Dairy"},
    {"name": "Baked Sweet Potato (150g)", "target": "sweet potato", "cal": 135.0, "pro": 3.0, "carb": 31.0, "fat": 0.2, "fiber": 4.9, "sugar": 9.7, "sodium": 54.0, "chol": 0.0, "vit_d": 0.0, "iron": 1.0, "folate": 9.0, "cat": "Vegetables"},
]


def search_reference_foods(query: str, limit: int = 20):
    q_clean = query.lower().strip()
    q_words = [w for w in q_clean.split() if len(w) > 1]
    
    exact_matches = []
    prefix_matches = []
    fuzzy_matches = []

    for item in REFERENCE_FOODS:
        name_lower = item["name"].lower()
        target_lower = item["target"].lower()

        # 1. Exact match on target or name
        if q_clean == target_lower or q_clean == name_lower:
            exact_matches.append(item)
        # 2. Substring match
        elif q_clean in target_lower or q_clean in name_lower or target_lower in q_clean:
            prefix_matches.append(item)
        # 3. Word token overlap
        elif any(w in name_lower or w in target_lower for w in q_words):
            fuzzy_matches.append(item)

    all_matches = exact_matches + prefix_matches + fuzzy_matches
    # Deduplicate while preserving rank order
    seen = set()
    unique_matches = []
    for m in all_matches:
        if m["name"] not in seen:
            seen.add(m["name"])
            unique_matches.append(m)
            if len(unique_matches) >= limit:
                break

    return unique_matches

