# ASR ATLAS: manual test on two phones

Write **Pass** or **Fail** in the Result column, with the time and what you saw. Leave it empty if you did not do the step. Take a screenshot of every Fail.

## Before you start

| Need | Details |
|---|---|
| Phone 1 | Android, with the **release** build of the field app. A development build does not start in flight mode. |
| Phone 2 | Any phone with Chrome, for the website. |
| Server | Running, with real data, and open to both phones over https. |
| Account A | Field engineer (EA) with at least one road work assigned, for Phone 1. |
| Account B | Reviewer (AE/AEE or above) of the same area, for Phone 2. It must be a different person from A. |
| Account C | An officer of **another** area. |
| A road work of A | It has a location and at least one photo viewpoint in the records. |
| A second viewpoint | One that has never been photographed, for the baseline test. |
| A computer with adb | Only for step 9.4. |

Stand somewhere safe. Keep faces and personal documents out of every photo.

**Take the first real photo as early as possible.** The two weekly photos must be real and taken on their true dates. Never change the phone's date.

Tester: ____________  Date: ____________  Phone 1 model and Android version: ____________  Phone 2: ____________

Work ID: ____________  Village: ____________  ID of a work in C's area: ____________

## 1. One suspected unconnected village (Phone 2, account B)

| No. | Do this | Expect | Result |
|---|---|---|---|
| 1.1 | Atlas, Filters, Road access: "Suspected unconnected" | The list shows only villages with the words "Suspected unconnected" | |
| 1.2 | Choose one village and open its dashboard | "Suspected unconnected" and "Needs field check" | |
| 1.3 | Read the Road access section | Doli status is on its own line. If it is missing it says "Not recorded" | |
| 1.4 | Read the nearest road, facilities and villages | Each part says "Straight-line distance" | |
| 1.5 | Compare the map check with the field check | They are two separate entries. The app never says "Confirmed" without an officer's field check | |

## 2. One mandal filter (Phone 2, account B)

| No. | Do this | Expect | Result |
|---|---|---|---|
| 2.1 | Atlas, Filters, choose one mandal | The count, the list and the map all change | |
| 2.2 | Compare the count at the top with "All records" in the list | The same number. Write it here: ______ | |
| 2.3 | Press Export (CSV), and count the rows without the heading | The same number | |
| 2.4 | Reload the page, then press Back | The filter stays after the reload. Back removes it | |

## 3. One road work (both phones)

| No. | Do this | Expect | Result |
|---|---|---|---|
| 3.1 | Phone 2: search for the road by name or ID and open it | The four answers are at the top: promised, delivered, holding it up, responsible | |
| 3.2 | Compare the money with the paper file, bill by bill | Pending = net amount passed − payments made. Claims not certified are apart | |
| 3.3 | Look for a missing value | It says "Not recorded", never 0 | |
| 3.4 | If the work is 100% done but has no transfer document | It says "Completed, handover pending", also on the map and in the list | |
| 3.5 | Phone 1: sign in as A and press "Update my round" | "Saved for offline at …", and the same road is in My round | |

## 4. Photo in flight mode (Phone 1, account A)

| No. | Do this | Expect | Result |
|---|---|---|---|
| 4.1 | At the road, switch on flight mode. Keep location on | The bar shows "No signal" | |
| 4.2 | Open the road, "Start the weekly report", then "Take: …" | The camera opens. There is no way to choose a picture from the gallery | |
| 4.3 | Take the photo and wait for the location | Distance and accuracy are shown. It can take 30 seconds or more | |
| 4.4 | Press "Save the photo", then "See the photo: …" | "Checked now: the photo is unchanged since it was taken." Check code, first 8 characters: ________ | |

## 5. Restart (Phone 1, still in flight mode)

| No. | Do this | Expect | Result |
|---|---|---|---|
| 5.1 | Swipe the app away, then open it | My round opens without a signal. The work has the tag "Draft" | |
| 5.2 | Open the work, "Go on with the draft", see the photo | The same photo and the same check code as in 4.4 | |
| 5.3 | Fill in the report and press "Save the report" | "Saved on this phone". "Handed over" cannot be chosen | |
| 5.4 | Restart the **phone**, and open the app in flight mode | My reports shows one report, "Pending sync" | |

## 6. Double sync (Phone 1, then Phone 2)

| No. | Do this | Expect | Result |
|---|---|---|---|
| 6.1 | In My reports, switch flight mode off and tap "Sync now" quickly several times | The report changes to "Reported, awaiting review" | |
| 6.2 | Phone 2, account B: open the road, "Weekly reports" | **One** new report, not two | |
| 6.3 | Phone 2: look at "Photos by viewpoint" | Each new photo is there **once** | |
| 6.4 | Make another report on another work. While it says "Sending", switch flight mode on. Wait a minute, switch it off, tap "Sync now" | It is sent, and is on the website once | |
| 6.5 | Ask the server team to count the rows with this report's UUID and photo UUIDs | One row for each | |

## 7. Review from a second account (Phone 2, account B)

| No. | Do this | Expect | Result |
|---|---|---|---|
| 7.1 | Before the review, read the progress at the top of the work | It has **not** changed. The new report is under "Reported, awaiting review" | |
| 7.2 | Press "Review this report" | Two photos of the same viewpoint, both dates and the gap in days, or it says that there is no earlier photo | |
| 7.3 | Press "Accept report" and confirm | The decision shows B's name and the time. The progress at the top changes | |
| 7.4 | Make another report as A. As B, press "Return report" with a reason and a deadline | The state is "Returned", with the reason and the deadline | |
| 7.5 | Phone 1: "Update my round" | The reason and the deadline are at the top of the work, with "Correct the returned report" | |
| 7.6 | Sign in on the website as A and try to review A's own report | There are no Accept and Return buttons | |

## 8. AI comparison

**Do not start 8.2 to 8.8 until the AI comparison screen is built.** Step 8.1 can be done now.

| No. | Do this | Expect | Result |
|---|---|---|---|
| 8.1 | **Baseline.** Phone 1: open the camera for a viewpoint that was never photographed | "First photo. This will be the baseline." | |
| 8.2 | Send that photo, and open its review on Phone 2 | "Baseline saved". No comparison and no progress result | |
| 8.3 | **Two real weekly photos.** Take the second one from the same viewpoint, in the next reporting week. First: ______ Second: ______ | The faint last photo helps you stand in the same place | |
| 8.4 | Send it, and open its review on Phone 2 | One of the four results, the uncertainty in words, "AI advises. The engineer decides.", and the real gap in days. No AI percentage | |
| 8.5 | Choose Disagree without a note, then with a note | It is refused without a note. With one, the AI result and the decision are two separate, dated entries | |
| 8.6 | **Cannot compare.** On another viewpoint with an earlier photo, take a very dark photo and choose "Keep this photo". Send it | "Cannot compare", the reason, and "This is not zero progress". If another result comes, write down which one | |
| 8.7 | After 8.6, look at the progress of the work | The AI result has not changed it | |
| 8.8 | Ask the server team to stop the AI service. Send a report and review it | "AI pending". Accept and Return still work | |

## 9. Refused access from another area

| No. | Do this | Expect | Result |
|---|---|---|---|
| 9.1 | Phone 2: sign in as B and open the work. Copy its address. Sign out | The sign-in page, with nothing of the work left | |
| 9.2 | Sign in as C and open the copied address | "You do not have access to this record". No name, amount, photo or phone number of the work | |
| 9.3 | Press the browser's Back button several times | Still nothing of that work | |
| 9.4 | Phone 1, signed in as A, connected to the computer: `adb shell am start -a android.intent.action.VIEW -d "atlasfield://works/<ID of a work in C's area>"` | "This work is not in your round" | |
| 9.5 | As C, search for the work by its name and ID | It is not found | |

## Problems found

| Step | What happened | Screenshot |
|---|---|---|
| | | |
| | | |
| | | |
