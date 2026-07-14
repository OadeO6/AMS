import os
import matplotlib.pyplot as plt
import numpy as np

# Ensure target directory exists
output_dir = "/home/oadeo6/Desktop/AMS"
os.makedirs(output_dir, exist_ok=True)

# Set style for academic/clean look
plt.style.use('seaborn-v0_8-whitegrid' if 'seaborn-v0_8-whitegrid' in plt.style.available else 'default')
plt.rcParams.update({
    'font.size': 11,
    'axes.labelsize': 12,
    'axes.titlesize': 13,
    'xtick.labelsize': 10,
    'ytick.labelsize': 10,
    'figure.titlesize': 14
})

# ---------------------------------------------------------------------------
# Chart 1: Auto-Grading Consistency (Regrading runs)
# ---------------------------------------------------------------------------
questions = ['Q1.1', 'Q1.2', 'Q1.3', 'Q1.4', 'Q1.5', 'Q2.1', 'Q2.2', 'Q2.3', 'Q3.1', 'Q3.2', 'Q3.3']
run1 = [4.0, 3.0, 2.0, 4.0, 4.0, 6.0, 8.0, 3.0, 3.0, 1.5, 6.0]
run2 = [4.0, 3.0, 2.0, 4.0, 4.0, 6.0, 6.0, 4.0, 3.0, 2.0, 6.0]
run3 = [4.0, 3.0, 2.0, 4.0, 4.0, 6.0, 6.0, 3.0, 4.5, 2.0, 8.0]

x = np.arange(len(questions))
width = 0.25

fig, ax = plt.subplots(figsize=(10, 5))
rects1 = ax.bar(x - width, run1, width, label='Run 1', color='#4F81BD')
rects2 = ax.bar(x, run2, width, label='Run 2', color='#C0504D')
rects3 = ax.bar(x + width, run3, width, label='Run 3', color='#9BBB59')

ax.set_ylabel('Assigned Score')
ax.set_title('AI Auto-Grading Consistency: Regrading Run Scores')
ax.set_xticks(x)
ax.set_xticklabels(questions)
ax.legend()
plt.tight_layout()
plt.savefig(os.path.join(output_dir, 'grading_consistency.png'), dpi=300)
plt.close()

# ---------------------------------------------------------------------------
# Chart 2: Ingestion Format Comparison (Word vs. Scan)
# ---------------------------------------------------------------------------
s_word1 = [4.0, 3.0, 2.0, 4.0, 4.0, 6.0, 8.0, 6.0, 3.0, 3.0, 8.0]
s_word2 = [4.0, 3.0, 3.0, 4.0, 4.0, 6.0, 8.0, 6.0, 3.0, 1.5, 6.0]
s_scan1 = [4.0, 3.0, 4.0, 4.0, 4.0, 6.0, 8.0, 6.0, 6.0, 6.0, 6.0]
s_scan2 = [4.0, 2.0, 3.0, 4.0, 4.0, 6.0, 8.0, 6.0, 5.0, 2.0, 6.0]

fig, ax = plt.subplots(figsize=(10, 5))
ax.plot(questions, s_word1, marker='o', linestyle='-', linewidth=2, label='Student A (Word)', color='#1F4E79')
ax.plot(questions, s_word2, marker='s', linestyle='--', linewidth=2, label='Student D (Word)', color='#2F75B5')
ax.plot(questions, s_scan1, marker='^', linestyle='-', linewidth=2, label='Student B (Scan)', color='#C65911')
ax.plot(questions, s_scan2, marker='d', linestyle='--', linewidth=2, label='Student C (Scan)', color='#F4B183')

ax.set_ylabel('Assigned Score')
ax.set_title('Ingestion Format Grading Robustness (Word vs. Scan)')
ax.legend()
plt.tight_layout()
plt.savefig(os.path.join(output_dir, 'ingestion_robustness.png'), dpi=300)
plt.close()

# ---------------------------------------------------------------------------
# Chart 3: Auto-Grading Latency Breakdown (Pie Chart)
# ---------------------------------------------------------------------------
labels = ['DB Load\n(158.68 ms)', 'File Download & Parse\n(2024.85 ms)', 'Prompt Build\n(5.17 ms)', 'Gemini AI Call\n(4332.05 ms)', 'DB Save\n(29.45 ms)']
sizes = [158.68, 2024.85, 5.17, 4332.05, 29.45]
colors = ['#D9D9D9', '#4F81BD', '#BFBFBF', '#C0504D', '#A5A5A5']

fig, ax = plt.subplots(figsize=(7, 7))
ax.pie(sizes, labels=labels, autopct='%1.1f%%', startangle=140, colors=colors, 
       textprops={'fontsize': 10}, wedgeprops={'edgecolor': 'w', 'linewidth': 1})
ax.set_title('AI Auto-Grading Latency Breakdown (Total: 6.55s)')
plt.tight_layout()
plt.savefig(os.path.join(output_dir, 'auto_grading_latency.png'), dpi=300)
plt.close()

# ---------------------------------------------------------------------------
# Chart 4: AI Tutor Latency Breakdown (Stacked Horizontal Bar)
# ---------------------------------------------------------------------------
tutor_phases = ['DB Load\n(50.9ms)', 'Queue Wait\n(0ms)', 'Prompt Build\n(0ms)', 'Time to First Token\n(7492.8ms)', 'Stream Completion\n(9085.3ms)', 'DB Persistence\n(3.7ms)']
tutor_durations = [50.93, 0.0, 0.01, 7492.81, 9085.33, 3.70]

fig, ax = plt.subplots(figsize=(9, 4.5))
y_pos = np.arange(len(tutor_phases))
ax.barh(y_pos, tutor_durations, align='center', color='#4F81BD')
ax.set_yticks(y_pos)
ax.set_yticklabels(tutor_phases)
ax.invert_yaxis()  # top-down
ax.set_xlabel('Duration (milliseconds)')
ax.set_title('AI Tutor Execution Latency Breakdown (Total: 16.63s)')
plt.tight_layout()
plt.savefig(os.path.join(output_dir, 'tutor_latency.png'), dpi=300)
plt.close()

# ---------------------------------------------------------------------------
# Chart 5: Context Strategy Scalability Projection
# ---------------------------------------------------------------------------
turns = np.arange(1, 21)
full_history = 190 + 250 * turns
summary_replay = np.full(20, 190 + 300)

fig, ax = plt.subplots(figsize=(8, 5))
ax.plot(turns, full_history, marker='o', linewidth=2, label='Full History (O(N) growth)', color='#C0504D')
ax.plot(turns, summary_replay, marker='s', linewidth=2, label='Summary Replay (O(1) constant)', color='#9BBB59')

ax.set_xlabel('Conversation Turn')
ax.set_ylabel('Input Token Count')
ax.set_title('Context Retention Strategy Token Consumption Projection')
ax.set_xticks(range(1, 21, 2))
ax.legend()
plt.tight_layout()
plt.savefig(os.path.join(output_dir, 'context_scalability.png'), dpi=300)
plt.close()

print("All charts successfully generated in:", output_dir)
