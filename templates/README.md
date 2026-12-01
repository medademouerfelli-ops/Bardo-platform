# Import templates

Fill these in a spreadsheet (Excel, Google Sheets, Numbers), export as **CSV**, then in the dashboard open **Opportunities → Import** or **Teams → Import team**, paste the CSV text (header row included) and click Import.

**Delete the three or four EXAMPLE rows first.** They are samples, not real data.

## opportunities-template.csv
| Column | Rules |
|---|---|
| title | At least 3 characters. |
| product | `GV` (volunteering), `GTe` (teaching) or `GTa` (professional). |
| country | English name, for example Portugal. It decides the region (Europe, Asia, South America, Egypt, or Other). |
| city | Optional. |
| duration_months | A number above 0 and up to 24, for example 1.5 or 6. |
| start_date | `YYYY-MM-DD`. |
| deadline | Optional, `YYYY-MM-DD`. Once the deadline has passed, the opportunity is left out of matching. |
| skills | Separated by semicolons. Use the names below for the best matching. |
| description | Optional but helps matching. Put it in double quotes if it contains commas. |
| slots | How many people you can place. Defaults to 1. |
| link | Optional, must start with https://. |

Up to 200 rows per import. A row that already exists (same title, country and start date) is skipped, so importing twice is safe. Rows with a mistake are skipped and reported by row number; the rest are added.

### Skill names the matching engine recognizes
Python, JavaScript, Web development, Java, C / C++, C# / .NET, Mobile development, SQL & databases, Data analysis, Machine learning / AI, Cybersecurity, DevOps & cloud, Networking & IT support, UI/UX design, Graphic design, Video & photo, Digital marketing, Social media, Marketing, Content writing, Sales, Customer service, Finance, Accounting, Project management, HR & recruitment, Operations & logistics, Consulting & strategy, Entrepreneurship, Excel & Office, Teaching, English teaching, French teaching, Children & youth, Public speaking, Volunteering & NGO, Events & community, Fundraising & partnerships, Leadership & teamwork, SDG & sustainability, Renewable energy, Research & science, Health & medicine, Mechanical engineering, Electrical & electronics, Civil engineering & architecture, Law, Tourism & hospitality, Arts & culture, English, French, Arabic, German, Spanish, Italian, Turkish, Portuguese, Chinese

## team-template.csv
| Column | Rules |
|---|---|
| name | At least 2 characters. |
| email | A real address. Assignment emails are sent here. |
| role | `product` (works an applicant after confirmation) or `am` (attraction manager, gets a personal form link). |
| dept_id | Required for `product`: `oGV`, `oGTe` or `oGTa`. Leave empty for `am`. |
| capacity | How many applicants the person can handle at once (1 to 50). Ignored for `am`. |

Up to 100 rows per import. Tick **Pause all current members first** to replace the example team; paused people can be resumed later. Then set each department's email under **Teams**.
