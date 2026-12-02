package com.edgo.widgets

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.ListView
import android.widget.TextView

/**
 * Allows the user to configure (or reconfigure on Android 12+) any EdGo widget
 * to display either All Active Courses or a specific course.
 */
class WidgetConfigActivity : Activity() {

  private data class CourseOption(
    val courseId: Int,
    val title: String,
    val subtitle: String,
  )

  private var appWidgetId: Int = AppWidgetManager.INVALID_APPWIDGET_ID

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setResult(RESULT_CANCELED)

    appWidgetId = intent?.extras?.getInt(
      AppWidgetManager.EXTRA_APPWIDGET_ID,
      AppWidgetManager.INVALID_APPWIDGET_ID,
    ) ?: AppWidgetManager.INVALID_APPWIDGET_ID

    if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
      finish()
      return
    }

    setContentView(R.layout.activity_widget_config)

    val listView = findViewById<ListView>(R.id.config_course_list)
    val courses = WidgetPreferences.getCourses(this)
    val currentSelection = WidgetPreferences.getWidgetCourseId(this, appWidgetId)

    val options = buildList {
      add(
        CourseOption(
          courseId = WidgetPreferences.ALL_COURSES_ID,
          title = getString(R.string.widget_config_all_courses),
          subtitle = if (courses.isEmpty()) {
            getString(R.string.widget_config_no_courses)
          } else {
            getString(R.string.widget_config_all_courses_sub)
          },
        ),
      )
      val active = courses.filter { it.status != "archived" }
      val archived = courses.filter { it.status == "archived" }
      for (c in active) {
        add(
          CourseOption(
            courseId = c.id,
            title = c.code.ifBlank { c.name },
            subtitle = c.name,
          ),
        )
      }
      for (c in archived) {
        add(
          CourseOption(
            courseId = c.id,
            title = "${c.code.ifBlank { c.name }} (Archived)",
            subtitle = c.name,
          ),
        )
      }
    }

    val adapter = object : ArrayAdapter<CourseOption>(
      this,
      android.R.layout.simple_list_item_2,
      android.R.id.text1,
      options,
    ) {
      override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
        val view = super.getView(position, convertView, parent)
        val item = options[position]
        val text1 = view.findViewById<TextView>(android.R.id.text1)
        val text2 = view.findViewById<TextView>(android.R.id.text2)
        val isSelected = item.courseId == currentSelection
        text1.text = if (isSelected) "✓ ${item.title}" else item.title
        text2.text = item.subtitle
        return view
      }
    }

    listView.adapter = adapter
    listView.setOnItemClickListener { _, _, position, _ ->
      val chosen = options[position]
      WidgetPreferences.setWidgetCourseId(this, appWidgetId, chosen.courseId)
      WidgetUpdater.refreshAllWidgets(this)

      val resultIntent = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
      setResult(RESULT_OK, resultIntent)
      finish()
    }
  }
}
