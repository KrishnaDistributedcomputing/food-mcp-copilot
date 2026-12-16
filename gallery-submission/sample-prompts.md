# Sample prompts (with the tool each should call)

1. "What peanut allergy alerts were issued in the last 90 days?" → recent_allergy_alerts (allergen peanut, days 90). Expect a list of undeclared-peanut recalls with dates and official notice links.
2. "Have there been any recalls of enoki mushrooms for Listeria?" → search_food_recalls (query "enoki listeria"). Expect Class 1 Listeria recalls with dates.
3. "How have egg prices changed in Canada over the last two years?" → food_price_trends (product eggs, months 24). Expect monthly Statistics Canada averages for Eggs, 1 dozen, with the 12-month change.
4. "Where in Canada is ground beef most expensive right now?" → food_price_trends (product ground beef, geography all).
5. "How much protein and fibre is in boiled lentils?" → search_nutrition then get_food_nutrients (food code 3393).
6. "What allergens are in Kraft smooth peanut butter?" → lookup_product_ingredients (query or barcode 0068100084245).
7. "Give me this month's food prices in Ontario as a spreadsheet." → export_food_csv (dataset prices, geography Ontario).
