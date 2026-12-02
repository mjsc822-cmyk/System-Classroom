# AI-Based Campus Space Intelligence System

Dashboard

Date Picker: The dashboard automatically starts with today's date, displayed in this format: 12-01-2026 Tuesday. You can select another date to view its information.

Summary Cards: Shows two important details:

Monitored Rooms: The total number of rooms being monitored.

Total Occupancy: The total number of students scheduled to use rooms on the selected date.

Room Table: Displays each room's Room ID, Building, Capacity, Occupancy, and Temperature.

Occupancy: Shows whether a room is Occupied or Not Occupied on the selected date.

View Details: Occupied rooms have a link that lets you see their class information, including the subject, course, professor, schedule, number of students, equipment used, and whether the schedule is permanent or temporary. It also shows how many times the room is used that day and the total number of students scheduled.

Temperature: Temperature readings are only shown for the current day, with a Cold, Normal, or Hot label. When viewing another date, the temperature displays N/A.

Weekends: All rooms are marked as Not Occupied on Saturdays and Sundays because regular classes are held from Monday to Friday.

Room Scheduling

Schedule Type: There are two types of schedules:

Permanent: Repeats every week until it is removed.

Temporary: Applies to one specific date only.

Class Details Form: Users must provide the following information:

Subject

Course, year, and section (required)

Professor's name (required)

Day of the week for permanent schedules, or a specific date for temporary schedules

Start and end times

Number of students

Room type: Any, Lecture, Computer Lab, or Science Lab

Required equipment: Projector, Whiteboard, Computers, Lab Bench, Sound System, or TV

Find Rooms: The system searches for rooms that match the class requirements.

Each result shows the room's capacity, available seats, and estimated number of people.

The best-matching room is highlighted.

Each room has an Assign This Room button.

The system checks the room's capacity, type, equipment, and existing schedules to avoid conflicts. Back-to-back classes are allowed.

When no suitable room is found, the system displays: "No room available for this schedule."

Schedules Table: Displays the Subject, Course, Professor, Day, Schedule Type, Date (for temporary schedules), Time, Number of Students, Room, Status, and Equipment Used.

Scheduling conflicts, such as double-bookings, are highlighted in red.

Removing a permanent schedule requires confirmation.

Temporary Schedules: These are automatically removed after their scheduled end time. Users can also remove them manually on the scheduled date.

Sample Schedules: The system includes five sample schedules, with one example for each weekday.

Room Information

Available Rooms: The system starts with 10 rooms:

4 rooms in the Old Building.

6 rooms in the New Building.

Room Types and Capacities:

Computer Lab – 40 seats

Lecture Room – 50 seats

Science Lab – 50 seats

Search and Filters: Users can search for rooms using their Room ID and filter the results by room type or building.

Room Details: Selecting a room highlights it with a blue border. Its information panel displays the building, room type, capacity, available equipment, and scheduled classes.

Add a New Room: Users can add rooms by entering the Room ID, Building, Room Type, Capacity, and available equipment. The system checks the information before saving.

Delete Room: Each room has a Delete button for removing it from the system.

Environmental Monitoring

Room Cards: Each room has its own card showing the current temperature in degrees Celsius (°C), along with a Cold, Normal, or Hot label.

Automatic Updates: Room temperatures refresh every five seconds. The page also displays the time of the last update.

Normal Temperature Range: The default normal range is 20°C to 28°C. This range can be changed in assets/js/environment.js.

Simulated Data: Temperature readings are simulated. The system does not currently use actual temperature sensors.

Chat Assistant

The chat assistant can be opened using the button at the bottom-right corner of the website.

Guided Room Assignment: The assistant can help users find and assign a suitable room directly through the website. This feature works without an internet connection.

Step 1: Choose whether the schedule is Permanent or Temporary.

Step 2: Enter all seven class details in one message, separated by commas. An example is provided to guide the user. If some information is missing or unclear, the assistant will only ask for the details that are still needed.

Step 3: Review the class information. The assistant then asks, "Do you need equipment?" If the answer is yes, users can select the required equipment from a checklist.

The system will never assign a room with fewer seats than the number of students.

Before saving, a confirmation card displays the assignment details. Users can cancel the process at any time.

Questions Using Gemini: Gemini can answer questions about available rooms, temperatures, schedules, and estimated room occupancy.

Rescheduling: When a schedule is changed, the assistant removes the old schedule and saves the updated one.

Additional Features: Includes quick-question buttons, a 12-second timeout, automatic fallback to other Gemini models, and simple error messages.

API Key: The assistant asks for a Gemini API key once. The key is stored only in the user's current browser.

Layout: On laptops, the assistant appears as a floating chat window. On phones, it opens as a panel at the bottom of the screen.
