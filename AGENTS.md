
# What to be aware of:
This folders serves as template for esp32 arduino project creation that prioritizes consistencies to a highest degree of similarity, likeness of the following
- backend
- frontend
- coding syntax and varialble and function naming 
regardless of project use cases preserving 
- header layout animation and its items color themes and sizes
- sidebar layout animation and its items color themes and sizes
- button design consistency
- dashboard/cards ayout animation and its items color themes and sizes,
- settings layout animation and its items color themes, positioning and sizes,
- animations, icons, login card, what ever applicable to a new project that uses the same functionality is 1:1 replicated
- reuse similar functions from the code, or dashboar folder whenever applicable, necessary and is required by the project
for example the wifi, pins, relays, firmware update, debugging, signout and etc with high degree of aplicability to current project to the end users of the web dashboard.
Aways don't assume, ask for guidance whenever your decisions deviate to the orginal folder templates or creating new pages not listed on the template. As for the elements 
colors styling roundness and animations pull the exact js code snippets from the dashboard folder, refer to the theming folder for the frontend guidelines. 
Every project created using this template must be ideally identical on all of the used elements styling color theming animations and icon selection.
If the supplied dashboard template is insufficient or required new elements make sure its look and feel will match the current.

# What to avoid:
- any changes that deviates from the original dashboard template from its original color styling look and feel. must ask first dont assume.
- deviating from coding syntax function naming from the coding and dashboard folder
- broken build that can't be compiled on the same arduino ide esp32 core and sdk version
- assuming without researching for validity, compatibility, usability and optimimal performance.
- duplication of functions like buttons, redundancies and like
- avoid adding notes, labels, cards that only a developer is familiar with
- avoid exposing the cpu used and other critical data that anyone can reverse engineer
- avoid reinventing if it already exist on the code and dashboard folder
- obvious common ai generated elements and styling like too rounded edges and the common colored left border card.
