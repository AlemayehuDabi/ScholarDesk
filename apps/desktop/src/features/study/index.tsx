import { GraduationCap } from "lucide-react";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";
import { Flashcards } from "./Flashcards";
import { useRecentStudy } from "./hooks";
import { Overview } from "./Overview";
import { AttemptView, QuizRunner } from "./QuizRunner";
import { Quizzes } from "./Quizzes";
import { Review } from "./Review";
import { StudyLayout } from "./StudyLayout";
import { Tutor } from "./Tutor";

FEATURES.register({
  id: "study", order: 40,
  nav: { to: "/study", labelKey: "nav.study", icon: GraduationCap, useRecent: useRecentStudy },
  routes: [{
    path: "study", element: <StudyLayout />,
    children: [
      { index: true, element: <Overview /> },
      { path: "flashcards", element: <Flashcards /> },
      { path: "review/:deckId", element: <Review /> },
      { path: "quizzes", element: <Quizzes /> },
      { path: "quiz/:quizId", element: <QuizRunner /> },
      { path: "attempt/:attemptId", element: <AttemptView /> },
      { path: "tutor", element: <Tutor /> },
    ],
  }],
});
COMMANDS.register({ id: "go.study", order: 40, labelKey: "nav.study", groupKey: "palette.groups.navigate", keywords: ["flashcards", "quiz", "exam"], run: ({ navigate }) => navigate("/study") });
